import { ACCEPTED_BY_MONGO, REJECTED_BY_MONGO, RUINED_BY_3_0_2 } from './timezone-names.fixture';

/**
 * The name a date carries must be the same in Node, Chrome, Firefox and
 * Safari, whatever timezone data each one ships. These tests load a fresh
 * copy of the library in simulated runtimes that disagree about names as much
 * as real ones can, and expect the same answers from all of them.
 *
 * Simulated, not real: the point is the extremes. No actual old browser runs
 * here.
 */

type Library = typeof import('../src/index');

interface Runtime {
  /** What `Intl.supportedValuesOf('timeZone')` returns; left out, it does not exist. */
  lists?: readonly string[];
  /** The identifiers `Intl.DateTimeFormat` throws a RangeError at. */
  refuses?: readonly string[];
}

const DEPRECATED = Object.keys(REJECTED_BY_MONGO);
const CANONICAL = [...new Set(Object.values(REJECTED_BY_MONGO))];
const EVERY_NAME = [...ACCEPTED_BY_MONGO, ...DEPRECATED];

/** The current names, and the same list with the 13 that ICU spells the old way. */
const IANA_LIST = ACCEPTED_BY_MONGO;
const ICU_LIST = ACCEPTED_BY_MONGO.map(tz =>
  RUINED_BY_3_0_2.includes(tz) ? DEPRECATED.find(old => REJECTED_BY_MONGO[old] === tz) : tz);

const RUNTIMES: [string, Runtime][] = [
  ['lists the old names, as ICU does (Node, Chrome)', { lists: ICU_LIST }],
  ['lists the current names, as IANA does (Firefox)', { lists: IANA_LIST }],
  ['cannot list its zones', {}],
  ['cannot list its zones and has a polyfill that lists none', { lists: [] }],
  ['is older than the renames and refuses the current names', { lists: ICU_LIST, refuses: CANONICAL }],
  ['has dropped the old names', { lists: IANA_LIST, refuses: DEPRECATED }],
];

const RealDateTimeFormat = Intl.DateTimeFormat;
const realSupportedValuesOf = Intl.supportedValuesOf;

/** Loads a copy of the library that only ever sees the given runtime. */
function load(runtime: Runtime): Library {
  const refused = new Set(runtime.refuses);
  Intl.DateTimeFormat = function (locales?: string, options?: Intl.DateTimeFormatOptions) {
    if (refused.has(options?.timeZone)) throw new RangeError(`Invalid time zone specified: ${options.timeZone}`);
    return new RealDateTimeFormat(locales, options);
  } as unknown as typeof Intl.DateTimeFormat;
  Intl.supportedValuesOf = runtime.lists && (() => [...runtime.lists]);

  let library: Library;
  jest.isolateModules(() => { library = require('../src/index'); });
  return library;
}

afterEach(() => {
  Intl.DateTimeFormat = RealDateTimeFormat;
  Intl.supportedValuesOf = realSupportedValuesOf;
});

/** Either side of the clock changes, in both hemispheres. */
const JANUARY = Date.UTC(2026, 0, 15, 12, 0, 0);
const JULY = Date.UTC(2026, 6, 15, 12, 0, 0);

/** The offset and DST of every renamed zone, in January and in July. */
function readOffsets({ DateTz }: Library): Record<string, unknown> {
  return Object.fromEntries([...DEPRECATED, ...CANONICAL].map(tz => [tz, [JANUARY, JULY].map(ts => {
    const { timezoneOffset, isDst } = new DateTz(ts, tz);
    return { timezoneOffset, isDst };
  })]));
}

let realOffsets: Record<string, unknown>;
beforeAll(() => { realOffsets = readOffsets(require('../src/index')); });

describe('the simulation', () => {
  it('refuses what it says it refuses', () => {
    load({ lists: ICU_LIST, refuses: CANONICAL });
    expect(() => new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Kyiv' })).toThrow(RangeError);
    expect(() => new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Kiev' })).not.toThrow();
    expect(Intl.supportedValuesOf('timeZone')).toContain('Asia/Saigon');
    expect(Intl.supportedValuesOf('timeZone')).not.toContain('Asia/Ho_Chi_Minh');
  });
});

describe.each(RUNTIMES)('a runtime that %s', (_label, runtime) => {
  it('gives every date the same timezone name as any other', () => {
    const { DateTz, setTzProvider } = load(runtime);
    // Only names matter here, and resolving 565 offsets is what takes time.
    setTzProvider({ offsetAt: () => ({ offset: 0, isDst: false }) });
    const wrong = EVERY_NAME
      .map(tz => ({ tz, expected: REJECTED_BY_MONGO[tz] ?? tz, actual: new DateTz(JULY, tz).timezone }))
      .filter(({ expected, actual }) => actual !== expected);
    expect(wrong).toEqual([]);
  });

  it('gives every date in a renamed zone its offset', () => {
    expect(readOffsets(load(runtime))).toEqual(realOffsets);
  });

  it('reads, parses and moves a date in a renamed zone', () => {
    const { DateTz } = load(runtime);
    const d = DateTz.parse('2026-03-28 12:30:00', undefined, 'Europe/Kyiv');
    expect(new Date(d.timestamp).toISOString()).toBe('2026-03-28T10:30:00.000Z');

    d.add(1, 'day'); // across the start of summer time
    expect(d.toString('YYYY-MM-DD HH:mm tz')).toBe('2026-03-29 12:30 Europe/Kyiv');
    expect(new Date(d.timestamp).toISOString()).toBe('2026-03-29T09:30:00.000Z');
    expect(JSON.parse(JSON.stringify(d))).toEqual({
      timestamp: d.timestamp, timezone: 'Europe/Kyiv', timezoneOffset: 3 * 3600000, isDst: true,
    });
  });

  it('still rejects an identifier that does not exist', () => {
    const { DateTz } = load(runtime);
    expect(() => new DateTz(JULY, 'Foo/Bar')).toThrow('Invalid timezone: Foo/Bar');
    expect(() => new DateTz(JULY, 'constructor')).toThrow('Invalid timezone: constructor');
  });
});

describe('a name that is not deprecated', () => {
  it('is kept where Intl only knows the zone it links to', () => {
    const { DateTz } = load({ refuses: ['Asia/Kashgar'] });
    const d = new DateTz(JULY, 'Asia/Kashgar');
    expect(d.timezone).toBe('Asia/Kashgar');
    expect(d.timezoneOffset).toBe(6 * 3600000);
  });

  it('is rejected where Intl knows the zone by no name at all', () => {
    const { DateTz } = load({ refuses: ['Pacific/Kanton', 'Pacific/Enderbury'] });
    expect(() => new DateTz(JULY, 'Pacific/Kanton')).toThrow('Invalid timezone: Pacific/Kanton');
    expect(() => new DateTz(JULY, 'Pacific/Enderbury')).toThrow('Invalid timezone: Pacific/Enderbury');
  });
});

describe('DateTz.supportedTimeZones()', () => {
  it('lists no deprecated name, and no name twice, where the runtime lists the old ones', () => {
    const listed = load({ lists: [...ICU_LIST, ...RUINED_BY_3_0_2] }).DateTz.supportedTimeZones();
    expect(listed.filter(tz => tz in REJECTED_BY_MONGO)).toEqual([]);
    expect(listed).toEqual(expect.arrayContaining([...RUINED_BY_3_0_2]));
    expect(listed).toHaveLength(new Set(listed).size);
  });
});
