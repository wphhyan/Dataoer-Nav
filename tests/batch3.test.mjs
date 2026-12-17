import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const { parseOrganizeResponse, applyOrganizeSuggestions } = await loadTsModule('src/utils/aiOrganize.ts');
const { normalizeWorkspaces, normalizeWidgets } = await loadTsModule('src/hooks/useConfig.ts');

const makeLink = (overrides = {}) => ({
    id: 'l1',
    title: 'Example',
    url: 'https://example.com',
    categoryId: 'dev',
    createdAt: 1,
    ...overrides,
});

test('AI organize parser handles fenced JSON, normalizes fields and rejects unknown categories', () => {
    const parsed = parseOrganizeResponse(`\`\`\`json
      {
        "description": "  A   concise   description  ",
        "tags": ["React", "react", "#Frontend"],
        "categoryId": "dev"
      }
    \`\`\``, ['dev', 'reading']);
    assert.deepEqual(parsed, {
        description: 'A concise description',
        tags: ['React', 'Frontend'],
        categoryId: 'dev',
    });

    const unknownCategory = parseOrganizeResponse(
        'prefix {"description":"Valid","tags":["one"],"categoryId":"missing"} suffix',
        ['dev']
    );
    assert.deepEqual(unknownCategory, {
        description: 'Valid',
        tags: ['one'],
    });

    assert.equal(parseOrganizeResponse('not json'), null);
    assert.equal(parseOrganizeResponse('{"tags":[]}'), null);
});

test('AI organize suggestions merge tags, update accepted links and leave others unchanged', () => {
    const original = [
        makeLink({ id: 'a', description: 'old', tags: ['React'], categoryId: 'dev' }),
        makeLink({ id: 'b', description: 'keep', tags: ['Keep'], categoryId: 'dev' }),
    ];
    const next = applyOrganizeSuggestions(original, {
        a: {
            description: 'new description',
            tags: ['react', 'AI'],
            categoryId: 'reading',
        },
    });

    assert.equal(next[0].description, 'new description');
    assert.deepEqual(next[0].tags, ['React', 'AI']);
    assert.equal(next[0].categoryId, 'reading');
    assert.equal(next[1], original[1]);
    assert.equal(original[0].description, 'old');
});

test('workspace and widget settings reject malformed values and clamp stored data', () => {
    const workspaces = normalizeWorkspaces([
        { id: ' work ', name: ' Work ', categoryIds: ['dev', 'dev', 3, 'reading'] },
        { id: 'work', name: 'Duplicate', categoryIds: ['other'] },
        { id: '', name: 'Missing id', categoryIds: [] },
        null,
    ]);
    assert.deepEqual(workspaces, [
        { id: 'work', name: 'Work', categoryIds: ['dev', 'reading'] },
    ]);

    const widgets = normalizeWidgets({
        note: { enabled: true, text: 'x'.repeat(2500) },
        countdown: { enabled: true, title: 'Launch', targetDate: '2027-01-01T00:00' },
        weather: { enabled: true, latitude: 120, longitude: -260, locationName: 'Home' },
    });
    assert.equal(widgets.note.enabled, true);
    assert.equal(widgets.note.text.length, 2000);
    assert.deepEqual(widgets.countdown, {
        enabled: true,
        title: 'Launch',
        targetDate: '2027-01-01T00:00',
    });
    assert.equal(widgets.weather.latitude, 90);
    assert.equal(widgets.weather.longitude, -180);
});
