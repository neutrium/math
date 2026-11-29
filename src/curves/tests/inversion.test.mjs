import { describe, it, expect } from 'vitest';
import { Curve } from '@neutrium/math/curves';
import { Curve as DecimalCurve, createDecimalCurveFactory } from '@neutrium/math/curves/decimal';
const number = x => Number(x.toString());
for (const [name, API] of [['number', Curve], ['decimal', DecimalCurve]]) describe(name + ' inversion', () => {
	it('solves increasing and decreasing equations with scaled axes', () => {
		const curve = API.polynomial({ coefficients: [40, -3, -.5], domain: [0, 6], origin: 10, scale: 2 });
		const basic = API.polynomial({ coefficients: [40, -3, -.5], domain: [0, 6] });
		expect(number(basic.solve(32)[0])).toBeCloseTo(2, 9);
		const scaled = API.polynomial({ coefficients: [1, 0, 1], origin: 10, scale: 2, domain: [10, 20] });
		expect(number(scaled.solve(5)[0])).toBeCloseTo(14, 9);
		expect(curve.solve(-100)).toEqual([]);
	});
	it('returns all polynomial roots, including tangencies and boundaries', () => {
		const curve = API.polynomial({ coefficients: [4, -4, 1], domain: [0, 4] });
		expect(curve.solve(1).map(number)).toEqual([1, 3]);
		expect(curve.solve(0).map(number)).toEqual([2]);
		expect(curve.solve(4).map(number)).toEqual([0, 4]);
		expect(curve.solve(-1)).toEqual([]);
		const cubic = API.polynomial({ coefficients: [-6, 11, -6, 1], domain: [0, 4] });
		const roots = cubic.solve(0).map(number);
		expect(roots).toHaveLength(3);
		roots.forEach((root, i) => expect(root).toBeCloseTo(i + 1, 8));
	});
	it('does not confuse small-amplitude curves with zero', () => {
		const curve = API.polynomial({ coefficients: [0, '1e-30'], domain: [0, 1] });
		expect(curve.solve('5e-31').map(number)).toEqual([.5]);
		expect(API.polynomial({ coefficients: ['1e-30'], domain: [0, 1] }).solve(0)).toEqual([]);
	});
	it('inverts power laws, linear/pchip interpolation and fitted curves', () => {
		const power = API.powerLaw({ offset: 40, coefficient: -2, exponent: .5, domain: [0, 4] });
		expect(number(power.solve(38)[0])).toBeCloseTo(1, 9);
		for (const method of ['linear', 'pchip']) {
			const curve = API.interpolate({ method, points: [[0, 4], [2, 0], [4, 4]] });
			const roots = curve.solve(1);
			expect(roots).toHaveLength(2);
			roots.forEach(x => expect(number(curve.evaluate(x))).toBeCloseTo(1, 8));
		}
		const { curve } = API.fit({ model: 'polynomial', degree: 2, points: [[0, 40], [2, 32], [4, 8]] });
		expect(number(curve.solve(32)[0])).toBeCloseTo(2, 8);
	});
	it('respects piecewise boundary ownership and domain restriction', () => {
		const segments = [
			{ kind: 'polynomial', coefficients: [20, -1], domain: [0, 2] },
			{ kind: 'polynomial', coefficients: [10, -1], domain: [2, 4] },
		];
		const curve = API.piecewise({ segments });
		expect(curve.solve(18)).toEqual([]);
		expect(curve.solve(15)).toEqual([]);
		expect(curve.solve(8).map(number)).toEqual([2]);
		expect(curve.solve(7).map(number)).toEqual([3]);
		expect(API.piecewise({ segments, domain: [1, 3] }).solve(19).map(number)).toEqual([1]);
	});
	it('reports infinite solution intervals and does not invert extrapolation', () => {
		const constant = API.polynomial({ coefficients: [2], domain: [0, 4] });
		expect(() => constant.solve(2)).toThrow(expect.objectContaining({ code: 'INVALID_INPUT', field: 'y' }));
		expect(constant.solve(1)).toEqual([]);
		for (const extrapolation of ['clamp', 'linear', 'error']) {
			const curve = API.polynomial({ coefficients: [1, 1], domain: [0, 2], extrapolation });
			expect(curve.solve(4)).toEqual([]);
			expect(curve.solve(1).map(number)).toEqual([0]);
		}
	});
	it('validates options and reports iteration exhaustion', () => {
		const curve = API.polynomial({ coefficients: [0, 0, 1], domain: [0, 2] });
		for (const tolerance of [0, -1, 1]) expect(() => curve.solve(2, { tolerance })).toThrow();
		for (const maxIterations of [0, -1, 1.5, NaN, null]) expect(() => curve.solve(2, { maxIterations })).toThrow();
		expect(() => curve.solve(2, { maxIterations: 1 })).toThrow(expect.objectContaining({ code: 'NON_CONVERGENCE' }));
		expect(() => curve.solve(Infinity)).toThrow();
		let reads = 0;
		expect(() => curve.solve(2, { get tolerance() { reads++; return .01; } })).toThrow();
		expect(reads).toBe(0);
	});
});
it('retains decimal coordinates beyond double precision', () => {
	const API = createDecimalCurveFactory({ precision: 60 });
	const curve = API.polynomial({ coefficients: [0, 1], domain: ['1', '1.000000000000000000000000000004'] });
	const roots = curve.solve('1.000000000000000000000000000002', { tolerance: '1e-50' });
	expect(roots[0].toString()).toBe('1.000000000000000000000000000002');
	expect(Object.isFrozen(roots)).toBe(true);
});
