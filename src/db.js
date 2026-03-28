export class SaladDB {
    constructor() {
        this.dbName = 'SaladProductivityDB';
        this.dbVersion = 1;
        this.db = null;
    }

    async init() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(this.dbName, this.dbVersion);

            request.onupgradeneeded = (event) => {
                const db = event.target.result;

                if (!db.objectStoreNames.contains('activities')) {
                    db.createObjectStore('activities', { keyPath: 'id', autoIncrement: true });
                }

                if (!db.objectStoreNames.contains('sessions')) {
                    db.createObjectStore('sessions', { keyPath: 'id', autoIncrement: true });
                }
            };

            request.onsuccess = (event) => {
                this.db = event.target.result;
                resolve(this.db);
            };

            request.onerror = (event) => {
                reject(event.target.error);
            };
        });
    }

    async addActivity(activity) {
        return this.performTransaction('activities', 'readwrite', (store) => {
            return store.add({
                ...activity,
                totalTimeSpent: 0,
                createdAt: new Date()
            });
        });
    }

    async getAllActivities() {
        return this.performTransaction('activities', 'readonly', (store) => {
            return store.getAll();
        });
    }

    async addSession(session) {
        return this.performTransaction('sessions', 'readwrite', async (store) => {
            const requestId = store.add({
                ...session,
                timestamp: new Date()
            });

            // Also update the activity's total time
            await this.updateActivityTime(session.activityId, session.duration);

            return requestId;
        });
    }

    async updateActivity(activity) {
        const transaction = this.db.transaction(['activities'], 'readwrite');
        const store = transaction.objectStore('activities');
        return new Promise((resolve, reject) => {
            const request = store.put(activity);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    async updateActivityTime(activityId, duration) {
        const transaction = this.db.transaction(['activities'], 'readwrite');
        const store = transaction.objectStore('activities');
        const request = store.get(Number(activityId));

        return new Promise((resolve, reject) => {
            request.onsuccess = () => {
                const activity = request.result;
                if (activity) {
                    activity.totalTimeSpent = (activity.totalTimeSpent || 0) + duration;
                    store.put(activity);
                }
                resolve();
            };
            request.onerror = () => reject(request.error);
        });
    }

    async getSessions() {
        return this.performTransaction('sessions', 'readonly', (store) => {
            return store.getAll();
        });
    }

    async performTransaction(storeName, mode, callback) {
        const transaction = this.db.transaction([storeName], mode);
        const store = transaction.objectStore(storeName);
        const request = callback(store);

        return new Promise((resolve, reject) => {
            if (request instanceof Promise) {
                request.then(resolve).catch(reject);
            } else {
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            }
        });
    }
}

export const db = new SaladDB();
