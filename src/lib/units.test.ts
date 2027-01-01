import { describe, expect, test } from 'vitest';
import { celsiusToFahrenheit, formatTemperature } from './units';

describe('celsiusToFahrenheit', () => {
	test('converts degrees', () => {
		expect(celsiusToFahrenheit(12.8)).toBeCloseTo(55.04, 2);
	});
});

describe('formatTemperature', () => {
	test('rounds to a whole degree Fahrenheit', () => {
		expect(formatTemperature(14.44)).toBe('58°F');
	});

	test('handles temperatures below freezing in Celsius', () => {
		expect(formatTemperature(-1.2)).toBe('30°F');
	});
});
