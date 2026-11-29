import type { CurveContext, Evaluator } from './context.js';
import type { CurveDefinition, Scalar } from './definition-types.js';
import type { SolveOptions } from './types.js';
import { fields, invalid, MathError } from './validation.js';

/** Backend-independent inverse lookup over the declared domain, never extrapolation. */
export function createCurveSolver<T>(context: CurveContext<T>, compile: (definition: CurveDefinition) => Evaluator<T>)
{
	const { n, add, sub, mul, div, abs, cmp, zero, one, two, encode, checked, rankTolerance } = context;
	const max = (a: T, b: T) => cmp(a, b) > 0 ? a : b;
	const min = (a: T, b: T) => cmp(a, b) < 0 ? a : b;

	return (definition: CurveDefinition, input: Scalar | T, options: SolveOptions = {}): readonly T[] => {
		fields(options, ['tolerance', 'maxIterations'], '');
		const tolerance = options.tolerance === undefined ? rankTolerance : n(options.tolerance as Scalar);

		if (cmp(tolerance, zero) <= 0 || cmp(tolerance, one) >= 0)
		{
			invalid('tolerance', 'Tolerance must be strictly between zero and one');
		}

		const iterations = (options.maxIterations === undefined ? 256 : options.maxIterations) as number;

		if (typeof iterations !== 'number' || !Number.isSafeInteger(iterations) || iterations < 1)
		{
			invalid('maxIterations', 'Expected a positive safe integer');
		}

		const target = n(input);
		const close = (a: T, b: T) => cmp(abs(sub(a, b)), mul(tolerance, max(one, max(abs(a), abs(b))))) <= 0;
		const valueAt = (evaluate: Evaluator<T>, x: T) => checked(evaluate(x, false));

		function bisect(evaluate: (x: T) => T, lower: T, upper: T): T
		{
			let lo = lower, hi = upper;
			const negative = cmp(evaluate(lo), zero) < 0;

			for (let i = 0; i < iterations; i++)
			{
				// Halve before adding to avoid overflow in same-sign endpoints.
				const mid = add(div(lo, two), div(hi, two));

				if (cmp(mid, lo) === 0 || cmp(mid, hi) === 0 || close(lo, hi))
				{
					return mid;
				}

				const value = checked(evaluate(mid));

				if (!cmp(value, zero))
				{
					return mid;
				}

				if ((cmp(value, zero) < 0) === negative)
				{
					lo = mid;
				}
				else
				{
					hi = mid;
				}
			}

			throw new MathError('Curve inversion did not converge', 'NON_CONVERGENCE', 'maxIterations');
		}

		function critical(data: Extract<CurveDefinition, { kind: 'polynomial' }>, lo: T, hi: T): T[]
		{
			if (data.coefficients.length <= 2)
			{
				return [];
			}

			const derivative = { ...data, coefficients: data.coefficients.slice(1).map((value, i) => encode(mul(n(value), n(i + 1)))) };
			const evaluate = compile(derivative);

			return onIntervals([lo, ...critical(derivative, lo, hi), hi], x => valueAt(evaluate, x), false)
				.filter(x => cmp(x, lo) > 0 && cmp(x, hi) < 0);
		}

		function onIntervals(points: T[], evaluate: (x: T) => T, detectFlat: boolean): T[]
		{
			const result: T[] = [];

			for (let i = 1; i < points.length; i++)
			{
				const a = points[i - 1]!, b = points[i]!;
				const fa = checked(evaluate(a)), fb = checked(evaluate(b));
				// Scale residuals to this interval, rather than an absolute unit,
				// so small-amplitude curves retain their roots.
				const residualTolerance = mul(tolerance, max(abs(fa), abs(fb)));
				const za = cmp(abs(fa), residualTolerance) <= 0, zb = cmp(abs(fb), residualTolerance) <= 0;

				if (detectFlat && !cmp(fa, zero) && !cmp(fb, zero) && cmp(a, b) < 0)
				{
					throw new MathError('Target has infinitely many solutions on a constant interval', 'INVALID_INPUT', 'y');
				}

				if (za)
				{
					result.push(a);
				}

				if (zb)
				{
					result.push(b);
				}

				if (!za && !zb && (cmp(fa, zero) < 0) !== (cmp(fb, zero) < 0))
				{
					result.push(bisect(evaluate, a, b));
				}
			}

			return result;
		}

		const roots: T[] = [];

		function visit(data: CurveDefinition, lower: T, upper: T, excludeUpper: boolean): void
		{
			const 	lo = max(n(data.domain![0]), lower),
					hi = min(n(data.domain![1]), upper);

			if (cmp(lo, hi) > 0 || (excludeUpper && cmp(lo, hi) === 0))
			{
				return;
			}

			if (data.kind === 'piecewise')
			{
				data.segments.forEach((segment, i) => {
					const segmentEnd = n(segment.domain![1]);
					visit(segment, lo, hi, (i < data.segments.length - 1 && cmp(segmentEnd, hi) <= 0) || excludeUpper);
				});

				return;
			}

			const evaluate = compile(data);
			let cuts: T[] = [];

			if (data.kind === 'polynomial')
			{
				cuts = critical(data, lo, hi);
			}

			if (data.kind === 'interpolation')
			{
				cuts = data.points.map(point => n(point[0])).filter(x => cmp(x, lo) > 0 && cmp(x, hi) < 0);
			}

			const candidates = onIntervals([lo, ...cuts, hi], x => sub(valueAt(evaluate, x), target), true);

			for (const x of candidates)
			{
				if (!(excludeUpper && cmp(x, hi) === 0))
				{
					roots.push(x);
				}
			}
		}

		visit(definition, n(definition.domain![0]), n(definition.domain![1]), false);
		roots.sort(cmp);

		return Object.freeze(roots.filter((root, i) => !i || !close(root, roots[i - 1]!)));
	};
}
