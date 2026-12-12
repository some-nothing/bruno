// Minimal replacement for the `query-string` package, whose only patched release is ESM-only and
// whose dependency `decode-uri-component` has unpatched advisories in the CommonJS-compatible range.

const strictEncode = (value) => encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

const toPair = (key, value) => (value === null ? strictEncode(key) : `${strictEncode(key)}=${strictEncode(value)}`);

/**
 * Parses `a=1&b=2&b=3` into `{ a: '1', b: ['2', '3'] }`. Keys without `=` get an empty string value.
 * The result has no prototype so keys such as `__proto__` stay plain data.
 */
export const parseQueryString = (input) => {
  const params = Object.create(null);
  for (const [key, value] of new URLSearchParams(input.replace(/^[?#&]/, ''))) {
    params[key] = key in params ? [].concat(params[key], value) : value;
  }
  return params;
};

/**
 * Inverse of `parseQueryString`: keeps key order, repeats the key for array values, skips `undefined`
 * and writes a bare key for `null`.
 */
export const stringifyQueryString = (params) => {
  return Object.entries(params)
    .flatMap(([key, value]) => [].concat(value).filter((item) => item !== undefined).map((item) => toPair(key, item)))
    .join('&');
};
