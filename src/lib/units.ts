export type UnitSystem = 'us';

export function celsiusToFahrenheit(c: number): number {
	return (c * 9) / 5 + 32;
}

const temperatureFormats: Record<UnitSystem, (celsius: number) => string> = {
	us: (celsius) => `${Math.round(celsiusToFahrenheit(celsius))}°F`
};

export function formatTemperature(celsius: number, system: UnitSystem = 'us'): string {
	return temperatureFormats[system](celsius);
}
