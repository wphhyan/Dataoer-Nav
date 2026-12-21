import type { PinyinTables } from './pinyinData';

export const CJK_START = 0x4e00;
export const CJK_END = 0x9fff;

let tables: PinyinTables | null = null;
let loadingPromise: Promise<void> | null = null;
let revision = 0;

/**
 * 懒加载拼音数据（约 30KB gzip 的独立 chunk），首屏不加载。
 */
export function ensurePinyinLoaded(): Promise<void> {
    if (tables) return Promise.resolve();
    if (!loadingPromise) {
        loadingPromise = import('./pinyinData')
            .then((mod) => {
                tables = mod.default;
                revision++;
            })
            .catch(() => {
                tables = { initials: '', syllableIndex: '', syllables: [] };
                revision++;
            });
    }
    return loadingPromise;
}

export function isPinyinLoaded(): boolean {
    return tables !== null;
}

export function setPinyinTables(next: PinyinTables | null): void {
    tables = next;
    loadingPromise = null;
    revision++;
}

export const getPinyinRevision = (): number => revision;

function lookupSyllable(ch: string): string {
    if (!tables) return '';
    const code = ch.codePointAt(0);
    if (code === undefined || code < CJK_START || code > CJK_END) return '';
    const offset = code - CJK_START;
    const encoded = tables.syllableIndex[offset];
    if (!encoded) return '';
    const index = encoded.codePointAt(0)! - CJK_START;
    return tables.syllables[index] || '';
}

function lookupInitial(ch: string): string {
    if (!tables) return '';
    const code = ch.codePointAt(0);
    if (code === undefined || code < CJK_START || code > CJK_END) return '';
    const initial = tables.initials[code - CJK_START];
    return initial && initial !== '0' ? initial : '';
}

/** 把文本转成无声调全拼（ASCII 字母/数字原样保留并小写），用于 "weixin" 匹配「微信」 */
export function toPinyinFull(text: string): string {
    if (!tables || !text) return '';
    let out = '';
    for (const ch of text.toLowerCase()) {
        if (/[a-z0-9]/.test(ch)) {
            out += ch;
            continue;
        }
        out += lookupSyllable(ch);
    }
    return out;
}

/** 把文本转成拼音首字母（ASCII 原样保留并小写），用于 "wx" 匹配「微信」 */
export function toPinyinInitials(text: string): string {
    if (!tables || !text) return '';
    let out = '';
    for (const ch of text.toLowerCase()) {
        if (/[a-z0-9]/.test(ch)) {
            out += ch;
            continue;
        }
        out += lookupInitial(ch);
    }
    return out;
}

/**
 * 判断文本是否通过拼音匹配查询词。查询词需为纯字母数字且长度 >= 2，
 * 全拼与首字母都支持前缀/包含匹配。
 */
export function matchesPinyin(text: string, token: string): boolean {
    if (!tables || !text || !token) return false;
    if (!/^[a-z0-9]+$/.test(token) || token.length < 2) return false;
    const full = toPinyinFull(text);
    if (full && full.includes(token)) return true;
    const initials = toPinyinInitials(text);
    return initials.length > 0 && initials.includes(token);
}

export function getPinyinMatchRanges(text: string, token: string): Array<[number, number]> {
    if (!tables || !/^[a-z0-9]{2,}$/.test(token)) return [];
    if (!/[\u4e00-\u9fff]/.test(text) && !text.toLowerCase().replace(/[^a-z0-9]/g, '').includes(token)) return [];
    for (const lookup of [lookupSyllable, lookupInitial]) {
        let value = '';
        const source: Array<[number, number]> = [];
        let offset = 0;
        for (const character of text) {
            const lower = character.toLowerCase();
            const projected = /^[a-z0-9]$/.test(lower) ? lower : lookup(character);
            value += projected;
            for (let index = 0; index < projected.length; index++) source.push([offset, offset + character.length]);
            offset += character.length;
        }
        const ranges: Array<[number, number]> = [];
        for (let index = value.indexOf(token); index >= 0; index = value.indexOf(token, index + token.length)) {
            ranges.push([source[index][0], source[index + token.length - 1][1]]);
        }
        if (ranges.length) return ranges;
    }
    return [];
}
