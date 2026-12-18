import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TOLERANCES,
  MM_DECIMAL_DEFAULTS,
  type BalloonItem,
  type ToleranceDefaults,
} from '../../types';
import {
  convertBalloonItemUnits,
  detectPrintUnitsFromText,
  formatFeatureControlFrame,
  parseDimensionCallout,
  recalculateMinMax,
} from '../dimensionParser';

const INCH_DEFAULTS: ToleranceDefaults = {
  ...DEFAULT_TOLERANCES,
  units: 'in',
};

const METRIC_DEFAULTS: ToleranceDefaults = {
  ...DEFAULT_TOLERANCES,
  units: 'mm',
  decimal: { ...MM_DECIMAL_DEFAULTS },
};

const ISO_M_DEFAULTS: ToleranceDefaults = {
  ...METRIC_DEFAULTS,
  mode: 'iso-2768',
  isoLinearClass: 'm',
  isoGeoClass: 'K',
};

describe('dimensionParser', () => {
  it('parses complex asymmetric callout: 4X Ø.500 +.002/-.001', () => {
    const res = parseDimensionCallout('4X Ø.500 +.002/-.001', INCH_DEFAULTS);
    expect(res.qty).toBe('4');
    expect(res.featureType).toBe('Diameter');
    expect(res.nominal).toBe('.500');
    expect(res.tolPlus).toBe('+.002');
    expect(res.tolMinus).toBe('-.001');
    expect(res.min).toBe('0.499');
    expect(res.max).toBe('0.502');
    expect(res.units).toBe('in');
  });

  it('parses symmetric bilateral dimensions with ± and +/-', () => {
    const a = parseDimensionCallout('2.500 ±.005', INCH_DEFAULTS);
    expect(a.featureType).toBe('Linear');
    expect(a.nominal).toBe('2.500');
    expect(a.min).toBe('2.495');
    expect(a.max).toBe('2.505');

    const b = parseDimensionCallout('2 x R 12.5 +/- 0.1', METRIC_DEFAULTS);
    expect(b.qty).toBe('2');
    expect(b.featureType).toBe('Radius');
    expect(b.nominal).toBe('12.5');
    expect(b.min).toBe('12.4');
    expect(b.max).toBe('12.6');
    expect(b.units).toBe('mm');
  });

  it('parses inline and stacked limit dimensions', () => {
    const inline = parseDimensionCallout('.248 - .252', INCH_DEFAULTS);
    expect(inline.nominal).toBe('0.250');
    expect(inline.tolPlus).toBe('+0.002');
    expect(inline.tolMinus).toBe('-0.002');
    expect(inline.min).toBe('0.248');
    expect(inline.max).toBe('0.252');

    const stacked = parseDimensionCallout('Ø.252\n.248', INCH_DEFAULTS);
    expect(stacked.featureType).toBe('Diameter');
    expect(stacked.min).toBe('0.248');
    expect(stacked.max).toBe('0.252');

    const oddStacked = parseDimensionCallout('.251\n.250', INCH_DEFAULTS);
    expect(oddStacked.nominal).toBe('0.2505');
    expect(oddStacked.tolPlus).toBe('+0.0005');
    expect(oddStacked.tolMinus).toBe('-0.0005');
    expect(oddStacked.min).toBe('0.250');
    expect(oddStacked.max).toBe('0.251');

    const surface = parseDimensionCallout('Ra 1.6 μm', METRIC_DEFAULTS);
    expect(surface.featureType).toBe('Surface');
    expect(surface.min).toBe('0');
    expect(surface.max).toBe('1.6');
  });

  it('parses angular dimensions with explicit and title-block default tolerances', () => {
    const explicit = parseDimensionCallout('45° ± 0.5°', INCH_DEFAULTS);
    expect(explicit.featureType).toBe('Angle');
    expect(explicit.nominal).toBe('45');
    expect(explicit.min).toBe('44.5');
    expect(explicit.max).toBe('45.5');
    expect(explicit.units).toBe('deg');

    const singleAngle = parseDimensionCallout('30°', INCH_DEFAULTS);
    expect(singleAngle.featureType).toBe('Angle');
    expect(singleAngle.min).toBe('29.5');
    expect(singleAngle.max).toBe('30.5');
    expect(singleAngle.units).toBe('deg');
  });

  it('applies title-block decimal tolerances for single nominals (.X, .XX, .XXX)', () => {
    const x2 = parseDimensionCallout('1.25', INCH_DEFAULTS);
    expect(x2.tolPlus).toBe('+0.01');
    expect(x2.min).toBe('1.24');
    expect(x2.max).toBe('1.26');

    const x3 = parseDimensionCallout('1.250', INCH_DEFAULTS);
    expect(x3.tolPlus).toBe('+0.005');
    expect(x3.min).toBe('1.245');
    expect(x3.max).toBe('1.255');

    const mmX1 = parseDimensionCallout('25.0', METRIC_DEFAULTS);
    expect(mmX1.tolPlus).toBe('+0.2');
    expect(mmX1.min).toBe('24.8');
    expect(mmX1.max).toBe('25.2');
    expect(mmX1.units).toBe('mm');
  });

  it('applies ISO 2768-1 lookup brackets when defaults.mode is iso-2768', () => {
    // 50 mm in ISO 2768-m (>30..120 mm) -> ±0.3 mm
    const linear = parseDimensionCallout('50', ISO_M_DEFAULTS);
    expect(linear.nominal).toBe('50');
    expect(linear.tolPlus).toBe('+0.3');
    expect(linear.tolMinus).toBe('-0.3');
    expect(linear.min).toBe('49.7');
    expect(linear.max).toBe('50.3');

    // R4 mm in ISO 2768-m broken edge (>3..6 mm) -> ±0.5 mm
    const radius = parseDimensionCallout('R4', ISO_M_DEFAULTS);
    expect(radius.featureType).toBe('Radius');
    expect(radius.tolPlus).toBe('+0.5');
    expect(radius.min).toBe('3.5');
    expect(radius.max).toBe('4.5');

    // 45° in ISO 2768-m default shorter leg (10..50 mm) -> ±0.5°
    const angle = parseDimensionCallout('45°', ISO_M_DEFAULTS);
    expect(angle.featureType).toBe('Angle');
    expect(angle.min).toBe('44.5');
    expect(angle.max).toBe('45.5');
  });

  it('converts BalloonItem dimensional fields accurately between inches and millimeters', () => {
    const inchItem: BalloonItem = {
      id: 'conv-1',
      charNo: '1',
      page: 1,
      x: 0.5,
      y: 0.5,
      source: 'pdf-text',
      refLocation: 'Sht 1, Zone B4',
      designator: '',
      requirement: '1.000 ±.005',
      results: '',
      tooling: '',
      ncrNumber: '',
      comments: '',
      qty: '1',
      featureType: 'Linear',
      nominal: '1.000',
      tolPlus: '+0.005',
      tolMinus: '-0.005',
      min: '0.995',
      max: '1.005',
      units: 'in',
      inspectionMethod: '',
      measuredValues: ['', '', ''],
    };

    const metricItem = convertBalloonItemUnits(inchItem, 'mm');
    expect(metricItem.units).toBe('mm');
    expect(Number(metricItem.nominal)).toBeCloseTo(25.4, 2);
    expect(Number(metricItem.tolPlus)).toBeCloseTo(0.13, 2);
    expect(Number(metricItem.min)).toBeCloseTo(25.27, 2);
    expect(Number(metricItem.max)).toBeCloseTo(25.53, 2);

    // Round-trip back to inch
    const backToInch = convertBalloonItemUnits(metricItem, 'in');
    expect(backToInch.units).toBe('in');
    expect(Number(backToInch.nominal)).toBeCloseTo(1.0, 2);

    // Non-linear angle units remain untouched
    const angleItem: BalloonItem = { ...inchItem, units: 'deg', nominal: '45' };
    expect(convertBalloonItemUnits(angleItem, 'mm')).toEqual(angleItem);
  });

  it('formats standardized GD&T Feature Control Frames cleanly', () => {
    expect(
      formatFeatureControlFrame({
        symbol: '⌖',
        diameterZone: true,
        tolerance: '0.005',
        materialModifier: 'Ⓜ',
        datumA: 'a',
        datumB: 'b',
        datumC: 'c',
      })
    ).toBe('[⌖ | Ø0.005 Ⓜ | A | B | C]');

    expect(
      formatFeatureControlFrame({
        symbol: '⏥',
        diameterZone: false,
        tolerance: '0.02',
        materialModifier: '',
        datumA: '',
        datumB: '',
        datumC: '',
      })
    ).toBe('[⏥ | 0.02]');
  });

  it('recalculates min/max cleanly on manual edits without float artifacts', () => {
    expect(recalculateMinMax('1.250', '+0.002', '-0.001')).toEqual({
      min: '1.249',
      max: '1.252',
    });
    // Unsigned positive number in -Tol acts as downward deviation
    expect(recalculateMinMax('10.00', '0.05', '0.02')).toEqual({
      min: '9.98',
      max: '10.05',
    });
    // Unilateral above nominal (+0.005 / +0.002)
    expect(recalculateMinMax('1.000', '+0.005', '+0.002')).toEqual({
      min: '1.002',
      max: '1.005',
    });
  });

  it('auto-detects native print units (following units on print)', () => {
    const mmExplicit = detectPrintUnitsFromText(
      'UNLESS OTHERWISE SPECIFIED DIMENSIONS ARE IN MILLIMETERS ISO 2768-mK'
    );
    expect(mmExplicit.units).toBe('mm');
    expect(mmExplicit.confidence).toBe('explicit');

    const inExplicit = detectPrintUnitsFromText(
      'UNLESS OTHERWISE SPECIFIED: DIMENSIONS ARE IN INCHES. .XX +/-.01 .XXX +/-.005'
    );
    expect(inExplicit.units).toBe('in');
    expect(inExplicit.confidence).toBe('explicit');

    const mmHeuristic = detectPrintUnitsFromText(
      '4X M6x1-6H THRU 0.50 12.5 0.05 25.0 mm'
    );
    expect(mmHeuristic.units).toBe('mm');

    const inHeuristic = detectPrintUnitsFromText(
      '2X 1/4-20 UNC-2B .250 .500 +/-.005'
    );
    expect(inHeuristic.units).toBe('in');
  });
});
