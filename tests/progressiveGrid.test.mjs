import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const {
    getProgressiveBlockSize,
    PROGRESSIVE_TARGET_CARDS,
    PROGRESSIVE_MAX_ROWS,
} = await loadTsModule('src/utils/progressiveGrid.ts');

test('progressive grid block sizes stay bounded for all column counts', () => {
    for (let columns = 1; columns <= 24; columns += 1) {
        const size = getProgressiveBlockSize(columns);
        assert.equal(size % columns, 0, `block ${size} should contain whole rows at ${columns} columns`);
        assert.ok(size >= columns, `block must contain at least one row at ${columns} columns`);
        assert.ok(size <= PROGRESSIVE_TARGET_CARDS, `block should stay <= target (${PROGRESSIVE_TARGET_CARDS}) at ${columns} columns`);
        assert.ok(size / columns <= PROGRESSIVE_MAX_ROWS);
    }

    assert.equal(getProgressiveBlockSize(8), 24);
    assert.equal(getProgressiveBlockSize(12), 24);
    assert.equal(getProgressiveBlockSize(1), 6);
    assert.equal(getProgressiveBlockSize(0), 6);
    assert.equal(getProgressiveBlockSize(Number.NaN), 6);
});
