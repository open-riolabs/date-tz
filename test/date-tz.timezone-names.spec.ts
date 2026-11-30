import { DateTz, IDateTz, TzExceptions } from '../src/index';
import { ACCEPTED_BY_MONGO, REJECTED_BY_MONGO, RUINED_BY_3_0_2 } from './timezone-names.fixture';

/**
 * MongoDB rejects the names IANA has retired, and a date operator that meets
 * one fails the whole pipeline. ICU still lists them, so 3.0.2 took a correct
 * name and handed back the retired one: Asia/Ho_Chi_Minh came out as
 * Asia/Saigon, and every mongoose write stored it.
 */

const TS = Date.UTC(2026, 7, 13, 11, 45, 0);
const HOUR = 3600000;

const REJECTED = Object.keys(REJECTED_BY_MONGO);
const reported = (tz: string) => new DateTz(TS, tz).timezone;

describe('the fixture', () => {
  it('holds the 70 names MongoDB rejects, each with a canonical name it accepts', () => {
    expect(REJECTED).toHaveLength(70);
    expect(Object.values(REJECTED_BY_MONGO).filter(tz => !ACCEPTED_BY_MONGO.includes(tz))).toEqual([]);
    expect(REJECTED.filter(tz => ACCEPTED_BY_MONGO.includes(tz))).toEqual([]);
  });
});

describe('a date never carries a deprecated timezone name', () => {
  it.each([...RUINED_BY_3_0_2])('keeps %s', tz => {
    expect(reported(tz)).toBe(tz);
  });

  it.each(Object.entries(REJECTED_BY_MONGO))('turns %s into %s', (deprecated, canonical) => {
    expect(reported(deprecated)).toBe(canonical);
  });

  it('keeps every name MongoDB accepts', () => {
    const changed = ACCEPTED_BY_MONGO.filter(tz => reported(tz) !== tz).map(tz => `${tz} -> ${reported(tz)}`);
    expect(changed).toEqual([]);
  });

  it('keeps links that are not deprecated', () => {
    expect(reported('America/Nassau')).toBe('America/Nassau');
    expect(reported('America/Montreal')).toBe('America/Montreal');
  });

  it('reports none for any identifier the library knows', () => {
    const deprecated = DateTz.timezones().filter(tz => reported(tz) in REJECTED_BY_MONGO);
    expect(deprecated).toEqual([]);
  });

  it('whichever way the date is built', () => {
    const built: Record<string, IDateTz> = {
      constructor_number: new DateTz(TS, 'Asia/Saigon'),
      constructor_object: new DateTz({ timestamp: TS, timezone: 'Asia/Saigon' }),
      now: DateTz.now('Asia/Saigon'),
      parse: DateTz.parse('2026-08-13 18:45:00', undefined, 'Asia/Saigon'),
      setTimezone: new DateTz(TS, 'Europe/Rome').setTimezone('Asia/Saigon'),
      cloneToTimezone: new DateTz(TS, 'Europe/Rome').cloneToTimezone('Asia/Saigon'),
    };
    const wrong = Object.entries(built).filter(([, date]) => date.timezone !== 'Asia/Ho_Chi_Minh').map(([how]) => how);
    expect(wrong).toEqual([]);
  });

  it('without moving the instant or the wall clock', () => {
    const d = DateTz.parse('2026-08-13 18:45:00', undefined, 'Asia/Saigon');
    expect(d.timestamp).toBe(TS);
    expect(d.toString('YYYY-MM-DD HH:mm:ss tz')).toBe('2026-08-13 18:45:00 Asia/Ho_Chi_Minh');
    expect(d.timezoneOffset).toBe(7 * HOUR);
  });
});

describe('dates that still hold a deprecated name', () => {
  // Documents written before this release hold one, and reach compare() as
  // plain objects that nothing has normalized.
  const stored: IDateTz = { timestamp: TS - HOUR, timezone: 'Asia/Saigon' };

  it('compare with dates that hold the canonical one', () => {
    const date = new DateTz(TS, 'Asia/Ho_Chi_Minh');
    expect(date.isComparable(stored)).toBe(true);
    expect(date.compare(stored)).toBe(HOUR);
  });

  it('compare when the name was assigned to the field directly', () => {
    const date = new DateTz(TS, 'Asia/Ho_Chi_Minh');
    date.timezone = 'Asia/Saigon';
    expect(date.compare({ timestamp: TS, timezone: 'Asia/Ho_Chi_Minh' })).toBe(0);
  });

  it('still do not compare with a different zone, even one on the same clock', () => {
    expect(new DateTz(TS, 'Asia/Bangkok').isComparable(stored)).toBe(false);
    expect(() => new DateTz(TS, 'Asia/Bangkok').compare(stored)).toThrow('different timezones');
    expect(new DateTz(TS, 'America/Toronto').isComparable({ timestamp: TS, timezone: 'America/Montreal' })).toBe(false);
  });
});

describe('TzExceptions', () => {
  afterEach(() => TzExceptions.reset());

  it.each([
    ['the canonical name', 'Asia/Ho_Chi_Minh'],
    ['the deprecated name', 'Asia/Saigon'],
  ])('registered under %s apply to dates created under either', (_label, registered) => {
    TzExceptions.register({ timezone: registered, offset: 480, isDst: false });
    expect(TzExceptions.list().map(e => e.timezone)).toContain('Asia/Ho_Chi_Minh');
    expect(new DateTz(TS, 'Asia/Ho_Chi_Minh').timezoneOffset).toBe(8 * HOUR);
    expect(new DateTz(TS, 'Asia/Saigon').timezoneOffset).toBe(8 * HOUR);
  });
});
