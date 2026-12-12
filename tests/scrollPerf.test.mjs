import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const {
    createStreamAnchorStore,
} = await loadTsModule('src/utils/streamAnchorStore.ts');

const {
    estimateStreamSectionHeight,
} = await loadTsModule('src/utils/streamLayout.ts');

const {
    getCachedDarkTreatment,
    scheduleDarkIconDetection,
} = await loadTsModule('src/utils/darkIconDetect.ts');

test('createStreamAnchorStore deduplicates updates and manages subscriptions', () => {
    const store = createStreamAnchorStore('all');
    assert.equal(store.getSnapshot(), 'all');

    let notifyCount = 0;
    const seen = [];
    const unsubscribe = store.subscribe(() => {
        notifyCount += 1;
        seen.push(store.getSnapshot());
    });

    // Setting the same anchor is a no-op
    store.setAnchor('all');
    assert.equal(notifyCount, 0);

    store.setAnchor('dev');
    assert.equal(store.getSnapshot(), 'dev');
    assert.equal(notifyCount, 1);

    store.setAnchor('dev');
    assert.equal(notifyCount, 1);

    store.setAnchor('ai');
    assert.deepEqual(seen, ['dev', 'ai']);

    unsubscribe();
    store.setAnchor('tools');
    assert.equal(store.getSnapshot(), 'tools');
    assert.equal(notifyCount, 2);
});

test('estimateStreamSectionHeight handles collapsed states, card styles, subcategories, and bounds', () => {
    assert.equal(
        estimateStreamSectionHeight({
            ownCount: 24,
            children: [{ count: 16 }],
            cardStyle: 'detailed',
            isParentCollapsed: true,
        }),
        64
    );

    const detailedHeight = estimateStreamSectionHeight({
        ownCount: 8,
        cardStyle: 'detailed',
    });
    const simpleHeight = estimateStreamSectionHeight({
        ownCount: 8,
        cardStyle: 'simple',
    });
    const compactHeight = estimateStreamSectionHeight({
        ownCount: 8,
        cardStyle: 'compact',
    });
    assert.ok(detailedHeight > compactHeight);
    assert.ok(compactHeight > simpleHeight);

    const expandedChildHeight = estimateStreamSectionHeight({
        ownCount: 0,
        children: [{ count: 12, collapsed: false }, { count: 0, collapsed: false }],
        cardStyle: 'detailed',
    });
    const collapsedChildHeight = estimateStreamSectionHeight({
        ownCount: 0,
        children: [{ count: 12, collapsed: true }, { count: 0, collapsed: false }],
        cardStyle: 'detailed',
    });
    assert.ok(expandedChildHeight > collapsedChildHeight);

    const emptyHeight = estimateStreamSectionHeight({
        ownCount: 0,
        children: [],
        cardStyle: 'simple',
    });
    assert.ok(emptyHeight >= 64);

    const cappedHeight = estimateStreamSectionHeight({
        ownCount: 2000,
        cardStyle: 'detailed',
    });
    assert.equal(cappedHeight, 6000);
});

test('scheduleDarkIconDetection batches work in idle slices, caches results, and honors cancel', () => {
    const origRic = globalThis.requestIdleCallback;
    const origDoc = globalThis.document;

    let drawCount = 0;
    const idleCallbacks = [];
    const monoBlackRgba = new Uint8ClampedArray(24 * 24 * 4);
    for (let i = 0; i < 24 * 24; i += 1) {
        const offset = i * 4;
        monoBlackRgba[offset] = 10;
        monoBlackRgba[offset + 1] = 10;
        monoBlackRgba[offset + 2] = 10;
        monoBlackRgba[offset + 3] = 255;
    }

    globalThis.requestIdleCallback = (cb) => {
        idleCallbacks.push(cb);
        return idleCallbacks.length;
    };
    globalThis.document = {
        createElement: () => ({
            width: 0,
            height: 0,
            getContext: () => ({
                clearRect: () => {},
                drawImage: () => { drawCount += 1; },
                getImageData: () => ({ data: monoBlackRgba }),
            }),
        }),
    };

    try {
        const results = [];
        const fakeImg = { naturalWidth: 32, naturalHeight: 32 };

        const cancel1 = scheduleDarkIconDetection(fakeImg, 'https://idle.test/1.png', (t) => results.push(['1', t]));
        const cancel2 = scheduleDarkIconDetection(fakeImg, 'https://idle.test/2.png', (t) => results.push(['2', t]));
        scheduleDarkIconDetection(fakeImg, 'https://idle.test/3.png', (t) => results.push(['3', t]));
        scheduleDarkIconDetection(fakeImg, 'https://idle.test/4.png', (t) => results.push(['4', t]));
        scheduleDarkIconDetection(fakeImg, 'https://idle.test/5.png', (t) => results.push(['5', t]));
        scheduleDarkIconDetection(fakeImg, 'https://idle.test/6.png', (t) => results.push(['6', t]));

        // Zero synchronous pixel sampling during active scroll
        assert.equal(drawCount, 0);
        assert.equal(results.length, 0);
        assert.equal(getCachedDarkTreatment('https://idle.test/1.png'), undefined);
        assert.equal(idleCallbacks.length, 1);

        // Cancel item 2 before flush
        cancel2();
        // Calling cancel1 later after flush won't undo already flushed, so leave 1 active

        // First idle slice processes up to 4 non-cancelled entries (1, 3, 4, 5)
        idleCallbacks.shift()({ timeRemaining: () => 50 });
        assert.deepEqual(results, [
            ['1', 'invert'],
            ['3', 'invert'],
            ['4', 'invert'],
            ['5', 'invert'],
        ]);
        assert.equal(drawCount, 4);
        assert.equal(getCachedDarkTreatment('https://idle.test/1.png'), 'invert');
        assert.equal(getCachedDarkTreatment('https://idle.test/2.png'), undefined);
        assert.equal(idleCallbacks.length, 1);

        // Second idle slice processes remaining entry (6)
        idleCallbacks.shift()({ timeRemaining: () => 50 });
        assert.equal(results.length, 5);
        assert.deepEqual(results[4], ['6', 'invert']);
        assert.equal(drawCount, 5);
        assert.equal(idleCallbacks.length, 0);

        // Cached entry hits immediately without queueing or redrawing
        let cachedHit = null;
        const cancelCached = scheduleDarkIconDetection(fakeImg, 'https://idle.test/1.png', (t) => {
            cachedHit = t;
        });
        assert.equal(cachedHit, 'invert');
        assert.equal(drawCount, 5);
        assert.equal(idleCallbacks.length, 0);
        cancelCached();
        cancel1();
    } finally {
        if (origRic === undefined) {
            delete globalThis.requestIdleCallback;
        } else {
            globalThis.requestIdleCallback = origRic;
        }
        if (origDoc === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = origDoc;
        }
    }
});
