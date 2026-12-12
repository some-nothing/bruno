import { parseQueryString, stringifyQueryString } from './query-string';

describe('parseQueryString', () => {
  it('parses pairs in order and decodes values', () => {
    expect(Object.entries(parseQueryString('b=2&a=hello%20world&c=x+y'))).toEqual([
      ['b', '2'],
      ['a', 'hello world'],
      ['c', 'x y']
    ]);
  });

  it('collects repeated keys into an array', () => {
    expect(parseQueryString('tag=a&tag=b&tag=c').tag).toEqual(['a', 'b', 'c']);
  });

  it('gives keys without = an empty string and ignores a leading separator', () => {
    expect(Object.entries(parseQueryString('?flag&x=1'))).toEqual([['flag', ''], ['x', '1']]);
  });

  it('keeps bracket keys as plain keys', () => {
    expect(parseQueryString('a[b]=1')['a[b]']).toBe('1');
  });

  it('treats __proto__ as data', () => {
    const params = parseQueryString('__proto__=x');
    expect(params.__proto__).toBe('x');
    expect({}.x).toBeUndefined();
  });

  it('returns no keys for an empty string', () => {
    expect(Object.keys(parseQueryString(''))).toEqual([]);
  });
});

describe('stringifyQueryString', () => {
  it('keeps key order and repeats array keys', () => {
    expect(stringifyQueryString({ b: '2', a: ['1', '3'] })).toBe('b=2&a=1&a=3');
  });

  it('encodes reserved characters strictly', () => {
    expect(stringifyQueryString({ q: 'it\'s (a) test!*' })).toBe('q=it%27s%20%28a%29%20test%21%2A');
  });

  it('writes a bare key for null and skips undefined', () => {
    expect(stringifyQueryString({ a: null, b: undefined, c: 1 })).toBe('a&c=1');
  });
});
