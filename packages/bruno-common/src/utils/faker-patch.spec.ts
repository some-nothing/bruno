import { faker } from '@faker-js/faker';

describe('vendored @faker-js/faker expression evaluator', () => {
  it('resolves module and method expressions', () => {
    expect(faker.helpers.fake('{{number.int({"min":5,"max":5})}}')).toBe('5');
    expect(faker.helpers.fake('{{person.firstName}}')).not.toBe('');
  });

  it.each([
    '{{person.constructor.name}}',
    '{{person.__proto__.constructor.name}}',
    '{{location.nearbyGPSCoordinate.__proto__.constructor.name}}',
    '{{person.toString}}',
    '{{person.constructor.prototype}}'
  ])('refuses to walk the prototype chain: %s', (expression) => {
    expect(() => faker.helpers.fake(expression)).toThrow(/Cannot resolve expression/);
  });
});
