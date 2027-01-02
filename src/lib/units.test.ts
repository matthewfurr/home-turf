import { describe, expect, test } from 'vitest';
import {
	celsiusToFahrenheit,
	fahrenheitToCelsius,
	formatRain,
	formatTemperature,
	mmToInches
} from './units';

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

describe('fahrenheitToCelsius', () => {
	test('converts degrees', () => {
		expect(fahrenheitToCelsius(55)).toBeCloseTo(12.78, 2);
	});
});

describe('rainfall', () => {
	test('converts millimeters to inches', () => {
		expect(mmToInches(25.4)).toBe(1);
	});

	test('shows inches to one decimal', () => {
		expect(formatRain(5.08)).toBe('0.2 in');
		expect(formatRain(0)).toBe('0.0 in');
	});
});
