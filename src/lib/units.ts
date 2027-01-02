export type UnitSystem = 'us';

export function celsiusToFahrenheit(c: number): number {
	return (c * 9) / 5 + 32;
}

export function fahrenheitToCelsius(f: number): number {
	return ((f - 32) * 5) / 9;
}

export function mmToInches(mm: number): number {
	return mm / 25.4;
}

const temperatureFormats: Record<UnitSystem, (celsius: number) => string> = {
	us: (celsius) => `${Math.round(celsiusToFahrenheit(celsius))}°F`
};

export function formatTemperature(celsius: number, system: UnitSystem = 'us'): string {
	return temperatureFormats[system](celsius);
}

const rainFormats: Record<UnitSystem, (mm: number) => string> = {
	us: (mm) => `${mmToInches(mm).toFixed(1)} in`
};

export function formatRain(mm: number, system: UnitSystem = 'us'): string {
	return rainFormats[system](mm);
}

/** The value a milestone waits for, which is in °C for soil temperature and mm for rain. */
export function formatThreshold(measure: 'soil_temp' | 'rain', value: number): string {
	return measure === 'soil_temp' ? formatTemperature(value) : formatRain(value);
}
