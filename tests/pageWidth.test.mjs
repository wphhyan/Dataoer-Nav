import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const {
    CONTENT_WIDTH_DEFAULT,
    CONTENT_WIDTH_FULL,
    CONTENT_WIDTH_MAX,
    CONTENT_WIDTH_MIN,
    CONTENT_WIDTH_SLIDER_MAX,
    normalizeContentMaxWidth,
    contentWidthToSliderValue,
    sliderValueToContentWidth,
    getContentMaxWidthCss,
    formatContentWidthLabel,
    getCardGridTemplateColumns,
    estimateGridColumns,
    getEffectiveRenderedWidth,
} = await loadTsModule('src/utils/pageWidth.ts');

const {
    normalizeSiteSettings,
} = await loadTsModule('src/hooks/useConfig.ts');

const {
    estimateStreamSectionHeight,
} = await loadTsModule('src/utils/streamLayout.ts');

test('normalizeContentMaxWidth normalizes presets, bounds, rounding, and fallbacks', () => {
    assert.equal(normalizeContentMaxWidth(undefined), CONTENT_WIDTH_DEFAULT);
    assert.equal(normalizeContentMaxWidth(null), CONTENT_WIDTH_DEFAULT);
    assert.equal(normalizeContentMaxWidth(Number.NaN), CONTENT_WIDTH_DEFAULT);
    assert.equal(normalizeContentMaxWidth(-100), CONTENT_WIDTH_DEFAULT);
    assert.equal(normalizeContentMaxWidth(0), CONTENT_WIDTH_FULL);
    assert.equal(normalizeContentMaxWidth(500), CONTENT_WIDTH_MIN);
    assert.equal(normalizeContentMaxWidth(3600), CONTENT_WIDTH_MAX);
    assert.equal(normalizeContentMaxWidth(1759.6), 1760);
    assert.equal(normalizeContentMaxWidth(1920), 1920);
});

test('slider conversion round-trips pixel widths and full-width notch', () => {
    assert.equal(contentWidthToSliderValue(0), CONTENT_WIDTH_SLIDER_MAX);
    assert.equal(contentWidthToSliderValue(1600), 1600);
    assert.equal(sliderValueToContentWidth(CONTENT_WIDTH_SLIDER_MAX), 0);
    assert.equal(sliderValueToContentWidth(2500), 0);
    assert.equal(sliderValueToContentWidth(1920), 1920);
    assert.equal(sliderValueToContentWidth(800), CONTENT_WIDTH_MIN);
    assert.equal(sliderValueToContentWidth(Number.NaN), CONTENT_WIDTH_DEFAULT);
});

test('getContentMaxWidthCss and formatContentWidthLabel format pixel and full-width values', () => {
    assert.equal(getContentMaxWidthCss(0), 'none');
    assert.equal(getContentMaxWidthCss(1920), '1920px');
    assert.equal(getContentMaxWidthCss(undefined), '1600px');

    assert.equal(formatContentWidthLabel(0), '铺满 (100%)');
    assert.equal(formatContentWidthLabel(1920), '1920px');
    assert.equal(formatContentWidthLabel(undefined), '1600px');
});

test('getCardGridTemplateColumns uses auto-fill and safe min(100%, ...) tracks for all styles', () => {
    for (const style of ['detailed', 'simple', 'compact']) {
        const value = getCardGridTemplateColumns(style);
        assert.ok(value.startsWith('repeat(auto-fill, minmax(min(100%,'));
        assert.ok(!value.includes('auto-fit'));
    }
    assert.ok(getCardGridTemplateColumns('detailed').includes('182px'));
    assert.ok(getCardGridTemplateColumns('simple').includes('182px'));
    assert.ok(getCardGridTemplateColumns('compact').includes('clamp(100px, 28vw, 116px)'));
});

test('estimateGridColumns scales columns monotonically with width and guards edge cases', () => {
    assert.equal(estimateGridColumns(0, 'detailed'), 1);
    assert.equal(estimateGridColumns(-50, 'compact'), 1);
    assert.equal(estimateGridColumns(Number.NaN, 'simple'), 1);

    // 375px mobile viewport minus 32px horizontal padding = 343px inner width -> 3 compact columns
    assert.equal(estimateGridColumns(343, 'compact'), 3);

    const widths = [1200, 1600, 1920, 2240];
    for (const style of ['detailed', 'simple', 'compact']) {
        const cols = widths.map((w) => estimateGridColumns(w, style));
        for (let i = 1; i < cols.length; i += 1) {
            assert.ok(cols[i] >= cols[i - 1], `Expected ${style} cols at ${widths[i]} >= ${widths[i - 1]}`);
        }
        assert.ok(cols[cols.length - 1] > cols[0], `Expected ${style} cols at 2240 > 1200`);
    }

    assert.equal(estimateGridColumns(1600, 'detailed'), 8);
    assert.equal(estimateGridColumns(2240, 'detailed'), 8);
    assert.equal(estimateGridColumns(1600, 'compact'), 12);
    assert.ok(estimateGridColumns(1600, 'detailed', 2240) < estimateGridColumns(1600, 'detailed', 1600));
    assert.equal(estimateGridColumns(1600, 'detailed', 0), 1);
});

test('getEffectiveRenderedWidth caps by available screen width and handles full width', () => {
    assert.equal(getEffectiveRenderedWidth(1920, 1400), 1400);
    assert.equal(getEffectiveRenderedWidth(1200, 1400), 1200);
    assert.equal(getEffectiveRenderedWidth(0, 1400), 1400);
    assert.equal(getEffectiveRenderedWidth(0, null), null);
    assert.equal(getEffectiveRenderedWidth(1600, null), 1600);
});

test('normalizeSiteSettings normalizes contentMaxWidth properly', () => {
    assert.equal(normalizeSiteSettings(undefined).contentMaxWidth, 1600);
    assert.equal(normalizeSiteSettings({ contentMaxWidth: 0 }).contentMaxWidth, 0);
    assert.equal(normalizeSiteSettings({ contentMaxWidth: 2000 }).contentMaxWidth, 2000);
    assert.equal(normalizeSiteSettings({ contentMaxWidth: 500 }).contentMaxWidth, 960);
    assert.equal(normalizeSiteSettings({ contentMaxWidth: 3200 }).contentMaxWidth, 2400);
});

test('estimateStreamSectionHeight adapts to wider cards while staying compatible when omitted', () => {
    const defaultOmitted = estimateStreamSectionHeight({
        ownCount: 24,
        cardStyle: 'detailed',
    });
    const narrowHeight = estimateStreamSectionHeight({
        ownCount: 24,
        cardStyle: 'detailed',
        contentMaxWidth: 1200,
    });
    const wideHeight = estimateStreamSectionHeight({
        ownCount: 24,
        cardStyle: 'detailed',
        contentMaxWidth: 2240,
    });

    assert.ok(defaultOmitted > 0);
    assert.ok(wideHeight > narrowHeight);
});
