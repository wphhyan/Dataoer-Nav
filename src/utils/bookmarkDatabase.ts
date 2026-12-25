const DATABASE_NAME = 'dataoer-nav';
const STORE = 'snapshots';
const BOOKMARKS_KEY = 'bookmarks';

export interface BookmarkSnapshot {
    savedAt: number;
}

let database: Promise<IDBDatabase | null> | undefined;

function openDatabase(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    database ??= new Promise(resolve => {
        const request = indexedDB.open(DATABASE_NAME, 1);
        const timeout = setTimeout(() => resolve(null), 2000);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE);
        request.onerror = request.onblocked = () => {
            clearTimeout(timeout);
            resolve(null);
        };
        request.onsuccess = () => {
            clearTimeout(timeout);
            const db = request.result;
            db.onversionchange = () => {
                db.close();
                database = undefined;
            };
            database = Promise.resolve(db);
            resolve(db);
        };
    });
    return database;
}

export async function readBookmarkDatabase<T extends BookmarkSnapshot>(): Promise<T | null> {
    try {
        const db = await openDatabase();
        if (!db) return null;
        return await new Promise<T | null>(resolve => {
            const request = db.transaction(STORE).objectStore(STORE).get(BOOKMARKS_KEY);
            request.onsuccess = () => resolve(request.result ?? null);
            request.onerror = () => resolve(null);
        });
    } catch {
        return null;
    }
}

export async function writeBookmarkDatabase<T extends BookmarkSnapshot>(snapshot: T): Promise<boolean> {
    try {
        const db = await openDatabase();
        if (!db) return false;
        return await new Promise<boolean>(resolve => {
            const transaction = db.transaction(STORE, 'readwrite');
            const store = transaction.objectStore(STORE);
            const current = store.get(BOOKMARKS_KEY);
            current.onsuccess = () => {
                if (!current.result || current.result.savedAt <= snapshot.savedAt) store.put(snapshot, BOOKMARKS_KEY);
            };
            transaction.oncomplete = () => resolve(true);
            transaction.onabort = transaction.onerror = () => resolve(false);
        });
    } catch {
        return false;
    }
}
