// ===== DB MODULE =====
class SaladDB {
    constructor() {
        this.dbName = 'SaladProductivityDB';
        this.dbVersion = 2; // bumped for new groups store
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
                if (!db.objectStoreNames.contains('groups')) {
                    db.createObjectStore('groups', { keyPath: 'id', autoIncrement: true });
                }
            };

            request.onsuccess = (event) => {
                this.db = event.target.result;
                resolve(this.db);
            };

            request.onerror = (event) => reject(event.target.error);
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

    // --- Activities ---
    async addActivity(activity) {
        return this.performTransaction('activities', 'readwrite', (store) =>
            store.add({ ...activity, totalTimeSpent: 0, createdAt: new Date() })
        );
    }
    async getAllActivities() {
        return this.performTransaction('activities', 'readonly', (store) => store.getAll());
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

    async updateActivity(activity) {
        return this.performTransaction('activities', 'readwrite', (store) => store.put(activity));
    }

    // --- Sessions ---
    async addSession(session) {
        if (!session || session.isBreak || session.type === 'Break') return null; // Never save break time to focus sessions
        return this.performTransaction('sessions', 'readwrite', async (store) => {
            const req = store.add({ ...session, timestamp: new Date() });
            await this.updateActivityTime(session.activityId, session.duration);
            return req;
        });
    }
    async getSessions() {
        return this.performTransaction('sessions', 'readonly', (store) => store.getAll());
    }
    async deleteSession(id) {
        return this.performTransaction('sessions', 'readwrite', async (store) => {
            const req = store.get(Number(id));
            return new Promise((resolve, reject) => {
                req.onsuccess = async () => {
                    const session = req.result;
                    if (session) {
                        store.delete(Number(id));
                        if (session.activityId && session.duration) {
                            await this.updateActivityTime(session.activityId, -session.duration);
                        }
                    }
                    resolve();
                };
                req.onerror = () => reject(req.error);
            });
        });
    }

    // --- Groups ---
    async addGroup(group) {
        return this.performTransaction('groups', 'readwrite', (store) =>
            store.add({ ...group, createdAt: new Date() })
        );
    }
    async getAllGroups() {
        return this.performTransaction('groups', 'readonly', (store) => store.getAll());
    }
    async updateSession(id, patch) {
        return this.performTransaction('sessions', 'readwrite', async (store) => {
            const req = store.get(Number(id));
            return new Promise((resolve, reject) => {
                req.onsuccess = () => {
                    const session = req.result;
                    if (!session) { reject(new Error('session not found')); return; }
                    Object.assign(session, patch);
                    store.put(session);
                    resolve();
                };
                req.onerror = () => reject(req.error);
            });
        });
    }
    async deleteGroup(id) {
        return this.performTransaction('groups', 'readwrite', (store) => store.delete(Number(id)));
    }
    async updateGroup(id, patch) {
        const transaction = this.db.transaction(['groups'], 'readwrite');
        const store = transaction.objectStore('groups');
        const req = store.get(Number(id));
        return new Promise((resolve, reject) => {
            req.onsuccess = () => {
                const group = req.result;
                if (!group) { reject(new Error('not found')); return; }
                Object.assign(group, patch);
                store.put(group);
                resolve();
            };
            req.onerror = () => reject(req.error);
        });
    }

    async getBackupData() {
        const activities = await this.getAllActivities();
        const sessions = await this.getSessions();
        const groups = await this.getAllGroups();
        return {
            activities,
            sessions,
            groups,
            settings: {
                rating1: localStorage.getItem('rating-slider-1'),
                rating2: localStorage.getItem('rating-slider-2'),
                rating3: localStorage.getItem('rating-slider-3'),
                ringVolume: localStorage.getItem('ring-volume'),
            },
            version: this.dbVersion,
            exportedAt: new Date().toISOString()
        };
    }

    async importData(data) {
        if (!this.db) await this.init();
        const tx = this.db.transaction(['activities', 'sessions', 'groups'], 'readwrite');
        tx.objectStore('activities').clear();
        tx.objectStore('sessions').clear();
        tx.objectStore('groups').clear();

        if (data.activities && Array.isArray(data.activities)) {
            data.activities.forEach(item => tx.objectStore('activities').add(item));
        }
        if (data.sessions && Array.isArray(data.sessions)) {
            data.sessions.forEach(item => tx.objectStore('sessions').add(item));
        }
        if (data.groups && Array.isArray(data.groups)) {
            data.groups.forEach(item => tx.objectStore('groups').add(item));
        }

        return new Promise((resolve, reject) => {
            tx.oncomplete = () => {
                if (data.settings) {
                    if (data.settings.rating1) localStorage.setItem('rating-slider-1', data.settings.rating1);
                    if (data.settings.rating2) localStorage.setItem('rating-slider-2', data.settings.rating2);
                    if (data.settings.rating3) localStorage.setItem('rating-slider-3', data.settings.rating3);
                    if (data.settings.ringVolume) localStorage.setItem('ring-volume', data.settings.ringVolume);
                }
                resolve();
            };
            tx.onerror = () => reject(tx.error);
        });
    }
}

const db = new SaladDB();

// ===== STORAGE & BACKUP MODULES =====
const Storage = (() => {
    async function exportJSON() {
        try {
            const data = await db.getBackupData();
            const json = JSON.stringify(data, null, 2);
            const fileName = `salad_backup_${new Date().toISOString().slice(0,10)}.json`;

            // ── Try saving to the user-chosen folder (Chrome/Edge) ─────
            try {
                const dirHandle = await DirHandleDB.loadExportDir();
                if (dirHandle) {
                    const opts = { mode: 'readwrite' };
                    const granted =
                        (await dirHandle.queryPermission(opts)) === 'granted' ||
                        (await dirHandle.requestPermission(opts)) === 'granted';
                    if (granted) {
                        const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
                        const writable   = await fileHandle.createWritable();
                        await writable.write(json);
                        await writable.close();
                        alert(`✅ تم الحفظ في:\n📁 ${dirHandle.name}\/${fileName}`);
                        return;
                    }
                }
            } catch { /* folder unavailable → fall through */ }

            // ── Fallback: browser default download ─────────────────
            const blob = new Blob([json], { type: 'application/json' });
            const url  = URL.createObjectURL(blob);
            const a    = document.createElement('a');
            a.href     = url;
            a.download = fileName;
            a.click();
            URL.revokeObjectURL(url);

            // Show reminder if user set a custom path
            const savedPath = localStorage.getItem('manualExportPath');
            if (savedPath) {
                setTimeout(() => alert(
                    `✅ تم تنزيل الملف: ${fileName}\n\n📁 المجلد المختار:\n${savedPath}\n\n⚠️ انقل الملف يدوياً من التنزيلات إلى المجلد أعلاه.`
                ), 300);
            }
        } catch (err) { console.error('Export failed:', err); alert('فشل تصدير البيانات'); }
    }

    async function importJSON(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = async e => {
                try {
                    // ── 1. Parse JSON ──────────────────────────────────────
                    let data;
                    try {
                        data = JSON.parse(e.target.result);
                    } catch {
                        alert('❌ الملف تالف أو غير صالح\nلم يتم تغيير أي بيانات.');
                        resolve(false);
                        return;
                    }

                    // ── 2. Validate structure ──────────────────────────────
                    const hasActivities = Array.isArray(data.activities);
                    const hasSessions   = Array.isArray(data.sessions);
                    if (!hasActivities || !hasSessions) {
                        alert('❌ الملف لا يحتوي على بيانات صحيحة\nتأكد أنك اخترت ملف نسخة احتياطية من هذا التطبيق.');
                        resolve(false);
                        return;
                    }

                    // ── 3. Confirm then import ─────────────────────────────
                    if (confirm('سيتم استبدال جميع البيانات الحالية بالبيانات المستوردة. هل تريد الاستمرار؟')) {
                        await db.importData(data);
                        resolve(true);
                    } else {
                        resolve(false);
                    }
                } catch (err) {
                    alert('❌ حدث خطأ غير متوقع أثناء الاستيراد\nلم يتم تغيير أي بيانات.');
                    reject(err);
                }
            };
            reader.onerror = () => {
                alert('❌ تعذّر قراءة الملف\nتأكد من صلاحية الملف وحاول مرة أخرى.');
                reject(new Error('FileReader error'));
            };
            reader.readAsText(file);
        });
    }
    return { exportJSON, importJSON };
})();

const DirHandleDB = (() => {
    const DB_NAME = 'app_fs_db';
    const STORE = 'handles';
    const HANDLE_KEY = 'autoExportDir';
    function openDB() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = e => e.target.result.createObjectStore(STORE);
            req.onsuccess = e => resolve(e.target.result);
            req.onerror = e => reject(e.target.error);
        });
    }
    async function save(handle) {
        const dbInst = await openDB();
        const tx = dbInst.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(handle, HANDLE_KEY);
    }
    async function load() {
        const dbInst = await openDB();
        return new Promise((resolve) => {
            const req = dbInst.transaction(STORE, 'readonly').objectStore(STORE).get(HANDLE_KEY);
            req.onsuccess = e => resolve(e.target.result || null);
        });
    }
    // ── Manual export folder (separate key) ──────────────────
    const EXPORT_DIR_KEY = 'manualExportDir';
    async function saveExportDir(handle) {
        const dbInst = await openDB();
        const tx = dbInst.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(handle, EXPORT_DIR_KEY);
    }
    async function loadExportDir() {
        const dbInst = await openDB();
        return new Promise((resolve) => {
            const req = dbInst.transaction(STORE, 'readonly').objectStore(STORE).get(EXPORT_DIR_KEY);
            req.onsuccess = e => resolve(e.target.result || null);
        });
    }
    async function clearExportDir() {
        const dbInst = await openDB();
        const tx = dbInst.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(EXPORT_DIR_KEY);
        localStorage.removeItem('manualExportDirName');
    }
    return { save, load, saveExportDir, loadExportDir, clearExportDir };
})();

const AutoExport = (() => {
    const SETTINGS_KEY = 'app_auto_export_settings';
    function isSupported() {
        return typeof window.showDirectoryPicker === 'function';
    }
    function getSettings() {
        const raw = localStorage.getItem(SETTINGS_KEY);
        return raw ? JSON.parse(raw) : { enabled: false, lastExport: null, folderName: null };
    }
    function saveSettings(s) {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
    }
    async function verifyPermission(handle) {
        const opts = { mode: 'readwrite' };
        if ((await handle.queryPermission(opts)) === 'granted') return true;
        if ((await handle.requestPermission(opts)) === 'granted') return true;
        return false;
    }
    async function writeBackup(dirHandle, data) {
        const today = new Date().toISOString().slice(0, 10);
        const fileName = `salad_auto_backup_${today}.json`;
        const json = JSON.stringify(data, null, 2);
        const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(json);
        await writable.close();
        return fileName;
    }
    async function checkAndRun() {
        if (!isSupported()) return;
        const s = getSettings();
        const today = new Date().toISOString().slice(0, 10);
        if (!s.enabled || s.lastExport === today) return;
        try {
            const dirHandle = await DirHandleDB.load();
            if (dirHandle && await verifyPermission(dirHandle)) {
                const data = await db.getBackupData();
                await writeBackup(dirHandle, data);
                s.lastExport = today;
                saveSettings(s);
                console.log("✅ Auto backup saved");
            }
        } catch (err) { console.warn('Auto export skipped:', err); }
    }
    return { checkAndRun, isSupported, getSettings, saveSettings };
})();

// ===== UI HELPERS =====
const UI = {
    showModal(modalId) {
        const overlay = document.getElementById('modal-container');
        overlay.classList.remove('hidden');
        setTimeout(() => overlay.classList.add('active'), 10);
        overlay.querySelectorAll('.modal').forEach(m => m.classList.add('hidden'));
        document.getElementById(modalId).classList.remove('hidden');
    },
    hideModal() {
        const overlay = document.getElementById('modal-container');
        overlay.classList.remove('active');
        setTimeout(() => overlay.classList.add('hidden'), 300);
    },
    formatTime(seconds) {
        const hrs = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = seconds % 60;
        if (hrs > 0) {
            return `${hrs.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
        }
        return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
};

// ===== TIMER =====
class Timer {
    constructor(onComplete, onBreakComplete) {
        this.timeLeft = 900;
        this.totalTime = 900;
        this.elapsedTime = 0;
        this.isOpenMode = false;
        this.isBreakMode = false;
        this.breakDurationMinutes = 5;
        this.timerId = null;
        this.isRunning = false;
        this.expectedEndTime = null;
        this.startTime = null;
        this.activeActivityId = null;
        this.activeActivityName = '';
        this.activeGroupId = null;
        this.circumference = 2 * Math.PI * 110;
        this.speedFactor = 1; // Default speed
        this.isCompleted = false;
        this.onComplete = onComplete;
        this.onBreakComplete = onBreakComplete;
        this.elements = {};
    }

    bindElements(container) {
        this.elements = {
            time: container.querySelector('.timer-time'),
            progress: container.querySelector('.timer-progress'),
            startBtn: container.querySelector('#timer-start'),
            label: container.querySelector('.timer-activity-label'),
        };
        if (this.elements.progress) {
            // strokeDasharray is updated dynamically in updateDisplay
        }
        this.updateDisplay();
    }

    setActivity(activity) {
        this.isBreakMode = false;
        this.activeActivityId = activity.id;
        this.activeActivityName = activity.title;
        this.isOpenMode = (activity.duration === 0 || activity.isOpen === true);
        if (this.isOpenMode) {
            this.timeLeft = 0;
            this.totalTime = 0;
            this.elapsedTime = 0;
        } else {
            this.timeLeft = (activity.duration || 25) * 60;
            this.totalTime = this.timeLeft;
            this.elapsedTime = 0;
        }
    }

    setBreak(minutes) {
        this.pause();
        this.isBreakMode = true;
        this.isOpenMode = false;
        this.breakDurationMinutes = minutes;
        this.activeActivityId = null;
        this.activeActivityName = `استراحة (${minutes} د)`;
        this.activeGroupId = null;
        this.timeLeft = minutes * 60;
        this.totalTime = this.timeLeft;
        this.elapsedTime = 0;
        this.isCompleted = false;
    }

    setGroup(groupId) {
        this.activeGroupId = groupId;
    }

    toggle() {
        this.isRunning ? this.pause() : this.start();
    }

    start() {
        this.isCompleted = false;
        this.isRunning = true;
        if (this.elements.startBtn) {
            this.elements.startBtn.innerHTML = `<span class="pause-icon">⏸</span>`;
            this.elements.startBtn.classList.add('running');
        }
        clearInterval(this.timerId);

        if (this.isOpenMode) {
            this.startTime = Date.now() - (this.elapsedTime * 1000 / this.speedFactor);
            this.timerId = setInterval(() => {
                const now = Date.now();
                this.elapsedTime = Math.max(0, Math.floor((now - this.startTime) * this.speedFactor / 1000));
                this.updateDisplay();
            }, 1000 / this.speedFactor);
        } else {
            this.expectedEndTime = Date.now() + (this.timeLeft * 1000 / this.speedFactor);

            this.timerId = setInterval(() => {
                const now = Date.now();
                this.timeLeft = Math.max(0, Math.round((this.expectedEndTime - now) * this.speedFactor / 1000));
                this.updateDisplay();

                if (this.timeLeft <= 0) {
                    this.timeLeft = 0;
                    this.complete();
                }
            }, 1000 / this.speedFactor);
        }
    }

    pause() {
        this.isRunning = false;
        if (this.elements.startBtn) {
            this.elements.startBtn.innerHTML = `<span class="pause-icon">▶</span>`;
            this.elements.startBtn.classList.remove('running');
        }
        clearInterval(this.timerId);

        if (this.isOpenMode) {
            if (this.startTime) {
                const now = Date.now();
                this.elapsedTime = Math.max(0, Math.floor((now - this.startTime) * this.speedFactor / 1000));
                this.startTime = null;
            }
        } else {
            if (this.expectedEndTime) {
                const now = Date.now();
                this.timeLeft = Math.max(0, Math.round((this.expectedEndTime - now) * this.speedFactor / 1000));
                this.expectedEndTime = null;
            }
        }
        this.updateDisplay();
    }

    async complete() {
        this.pause();
        this.isCompleted = true;

        // If in Break Mode: do NOT save to database, do NOT add to focus totals!
        if (this.isBreakMode) {
            this.playBreakBeep();
            if (this.onBreakComplete) {
                this.onBreakComplete(this.breakDurationMinutes);
            }
            return;
        }

        const timeSpentSeconds = this.isOpenMode ? this.elapsedTime : (this.totalTime - this.timeLeft);
        const calcDuration = Math.round(timeSpentSeconds / 60);

        // Don't save sessions shorter than 10 seconds to avoid clutter
        if (timeSpentSeconds < 10) {
            this.reset();
            return;
        }
        const duration = Math.max(1, calcDuration);
        try {
            await db.addSession({
                activityId: this.activeActivityId,
                groupId: this.activeGroupId || null,
                duration,
                date: new Date().toISOString()
            });
        } catch (e) { console.error('session save failed', e); }
        this.playBeep();
        if (this.onComplete) this.onComplete(duration, this.activeActivityName);
        window.dispatchEvent(new CustomEvent('session-complete'));
    }

    playBreakBeep() {
        try {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            const playTone = (freq, start, duration) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.connect(gain); gain.connect(ctx.destination);
                osc.type = 'sine'; osc.frequency.value = freq;
                gain.gain.setValueAtTime(0.18, ctx.currentTime + start);
                gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + duration);
                osc.start(ctx.currentTime + start);
                osc.stop(ctx.currentTime + start + duration);
            };
            playTone(523.25, 0, 0.4); // C5
            playTone(659.25, 0.2, 0.4); // E5
            playTone(783.99, 0.4, 0.7); // G5
        } catch (e) { }
    }

    playBeep() {
        try {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain); gain.connect(ctx.destination);
            osc.type = 'sine'; osc.frequency.value = 880;
            gain.gain.setValueAtTime(0.15, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.5);
            osc.start(); osc.stop(ctx.currentTime + 1.5);
        } catch (e) { }
    }

    reset() {
        this.pause();
        this.isCompleted = false;
        if (this.isOpenMode) {
            this.elapsedTime = 0;
        } else {
            this.timeLeft = this.totalTime;
        }
        if (this.elements.startBtn) {
            this.elements.startBtn.innerHTML = `<span class="pause-icon">▶</span>`;
            this.elements.startBtn.classList.remove('running');
        }
        this.updateDisplay();
    }

    updateDisplay() {
        if (this.elements.time) {
            const displaySecs = this.isOpenMode ? this.elapsedTime : this.timeLeft;
            this.elements.time.textContent = UI.formatTime(displaySecs);
        }
        if (this.elements.progress) {
            const r = parseFloat(window.getComputedStyle(this.elements.progress).r) || 110;
            const c = 2 * Math.PI * r;
            this.elements.progress.style.strokeDasharray = `${c} ${c}`;
            if (this.isOpenMode) {
                const progress = (this.elapsedTime % 60) / 60;
                const offset = c - progress * c;
                this.elements.progress.style.strokeDashoffset = offset;
            } else if (this.totalTime > 0) {
                const offset = c - (this.timeLeft / this.totalTime) * c;
                this.elements.progress.style.strokeDashoffset = offset;
            }
        }
    }
}

// ===== ICONS & VEGETABLES =====
const icons = {
    cucumber: `<img src="media/cucumber.svg" alt="خيار">`,
    lemon: `<img src="media/lemon-citrina.svg" alt="ليمون">`,
    olive: `<img src="media/Olive.svg" alt="زيتون">`,
    carrot: `<img src="media/Carrot.svg" alt="جزر">`,
    tomato: `<img src="media/Tomatoe.svg" alt="طماطم">`,
    pepper: `<img src="media/pepper.svg" alt="فلفل">`,
    watermelon: `<img src="media/watermelon.svg" alt="بطيخ">`,
    turnip: `<img src="media/turnip.svg" alt="لفت">`,
    avocado: `<img src="media/Avocado.svg" alt="أفوكادو">`
};

const vegetables = [
    { title: 'خيار', duration: 15, icon: icons.cucumber, type: 'Salad' },
    { title: 'ليمون', duration: 10, icon: icons.lemon, type: 'Salad' },
    { title: 'زيتون', duration: 5, icon: icons.olive, type: 'Salad' },
    { title: 'جزر', duration: 30, icon: icons.carrot, type: 'Salad' },
    { title: 'طماطم', duration: 25, icon: icons.tomato, type: 'Salad' },
    { title: 'فلفل', duration: 20, icon: icons.pepper, type: 'Salad' },
    { title: 'بطيخ', duration: 60, icon: icons.watermelon, type: 'Salad' },
    { title: 'لفت', duration: 50, icon: icons.turnip, type: 'Salad' },
    { title: 'أفوكادو', duration: 40, icon: icons.avocado, type: 'Salad' },
    { title: 'جلسة مفتوحة', duration: 0, icon: '♾️', type: 'Salad', isOpen: true }
];

// Group colors palette
const GROUP_COLORS = [
    '#e91e8c', '#13b1a2', '#7c4dff', '#ff6d00',
    '#00bcd4', '#8bc34a', '#f44336', '#ffc107'
];

// ===== MAIN APP =====
class App {
    constructor() {
        this.currentView = 'home';
        this.pendingActivity = null; // activity waiting to be started
        this.breakMinutes = 5;
        this.timer = new Timer(
            (duration, name) => this.onSessionComplete(duration, name),
            (duration) => this.onBreakComplete(duration)
        );
        this.init();
    }

    async init() {
        try {
            await db.init();
            await this.seedData();
        } catch (e) {
            console.error('DB init failed', e);
        }
        this.setupStaticListeners();
        const savedView = localStorage.getItem('lastView') || 'home';
        const lastView = (savedView === 'timer-active' || savedView === 'timer-break') ? 'home' : savedView;
        this.renderView(lastView);
        this.registerServiceWorker();
        // Check for auto-export on startup
        AutoExport.checkAndRun();
    }

    async seedData() {
        const existing = await db.getAllActivities();
        if (existing.length === 0) {
            for (const veg of vegetables) await db.addActivity(veg);
        } else {
            // Force update icons for existing "Salad" type activities
            const saladActivities = existing.filter(a => a.type === 'Salad');
            let updated = false;
            for (const veg of vegetables) {
                const match = saladActivities.find(a => a.title === veg.title);
                // Check if it's an old SVG icon (contains <svg) or old placeholder
                if (match && (match.icon.includes('<svg') || match.icon !== veg.icon)) {
                    match.icon = veg.icon;
                    await db.updateActivity(match);
                    updated = true;
                }
            }
            // Ensure open session activity exists
            const hasOpen = existing.some(a => a.duration === 0 || a.title === 'جلسة مفتوحة');
            if (!hasOpen) {
                const openVeg = vegetables.find(v => v.duration === 0);
                if (openVeg) await db.addActivity(openVeg);
            }
            if (updated) console.log('Icons updated to media files.');
        }
    }

    setupStaticListeners() {
        // Sidebar nav
        document.querySelectorAll('.nav-item').forEach(item => {
            item.onclick = () => {
                const view = item.dataset.view;
                // If timer is running, warn
                if (this.timer.isRunning && view !== 'timer-active' && view !== 'timer-break') {
                    if (!confirm('المؤقت قيد التشغيل. هل تريد مغادرة شاشة العداد؟')) return;
                    this.timer.pause();
                }
                this.renderView(view);
                document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
                item.classList.add('active');
                document.querySelector('.sidebar').classList.remove('active');
            };
        });

        // FAB → add activity
        document.getElementById('global-fab').onclick = () => UI.showModal('modal-add-activity');

        // Sidebar toggle (delegated)
        document.addEventListener('click', (e) => {
            if (e.target.closest('#sidebar-toggle')) {
                document.querySelector('.sidebar').classList.toggle('active');
            }
            if (e.target.closest('#sidebar-collapse-btn')) {
                document.querySelector('.sidebar').classList.toggle('collapsed');
            }
        });

        // Add Activity form
        document.getElementById('form-add-activity').onsubmit = async (e) => {
            e.preventDefault();
            const f = new FormData(e.target);
            await db.addActivity({
                title: f.get('title'),
                type: f.get('type') || 'Salad',
                icon: f.get('icon') || '🥗',
                duration: parseInt(f.get('duration')) || 25,
            });
            UI.hideModal();
            e.target.reset();
            if (this.currentView === 'activities') this.renderView('activities');
        };

        // Add Group form
        document.getElementById('form-add-group').onsubmit = async (e) => {
            e.preventDefault();
            const f = new FormData(e.target);
            const color = document.getElementById('selected-group-color').value || GROUP_COLORS[0];
            await db.addGroup({
                name: f.get('name'),
                emoji: f.get('emoji') || '📁',
                color,
            });
            UI.hideModal();
            e.target.reset();
            if (this.currentView === 'groups') this.renderView('groups');
        };

        // Break Modal choices
        document.querySelectorAll('.btn-break-modal-choice').forEach(btn => {
            btn.onclick = () => {
                const mins = parseInt(btn.dataset.mins, 10);
                UI.hideModal();
                this.startBreak(mins);
            };
        });

        // Modal close
        document.getElementById('modal-container').onclick = (e) => {
            if (e.target.id === 'modal-container') UI.hideModal();
        };
        document.addEventListener('hide-modal', () => UI.hideModal());

        // Session complete event
        window.addEventListener('session-complete', () => {
            this.updateDailyProgress();
        });

        // Warn when closing browser window/tab if a session is active
        window.addEventListener('beforeunload', (e) => {
            const isSessionActive = this.timer && !this.timer.isCompleted && (
                this.timer.isRunning ||
                ((this.currentView === 'timer-active' || this.currentView === 'timer-break') && this.timer.timeLeft < this.timer.totalTime)
            );
            if (isSessionActive) {
                e.preventDefault();
                e.returnValue = '';
                return '';
            }
        });
    }

    getArabicDate() {
        return new Date().toLocaleDateString('ar-EG', {
            weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
        });
    }

    async renderView(view) {
        this.currentView = view;
        localStorage.setItem('lastView', view);
        const main = document.getElementById('main-content');
        const fab = document.getElementById('global-fab');
        fab.classList.add('hidden');

        // Update nav active state
        document.querySelectorAll('.nav-item').forEach(i => {
            i.classList.toggle('active', i.dataset.view === view);
        });

        switch (view) {

            // ── HOME (vegetable picker) ──────────────
            case 'home': {

                
                main.innerHTML = `
                    <div class="home-scroll-area">
                        <div class="view-header">
                            <button class="menu-btn" id="sidebar-toggle">☰</button>
                            <h1>${this.getArabicDate()}</h1>
                            <div style="display:flex; gap:6px; align-items:center;">
                                <button class="btn-quick-break" id="btn-quick-break" title="أخذ استراحة">☕ استراحة</button>
                                <button class="btn-export-json" id="btn-export-json">⬇️ تصدير</button>
                            </div>
                        </div>
                        <div id="quick-salad-grid" class="quick-salad-grid"></div>
                    </div>
                    <div class="bottom-status">
                        <div class="status-info">
                            <div class="stars-container">★ ★ ★</div>
                            <div class="achievement-text">إنجاز اليوم: <span id="daily-min">0</span> دقيقة</div>
                            <div class="salad-icon">🥗</div>
                        </div>
                        <div class="progress-track">
                            <div id="daily-progress-fill" class="progress-fill" style="width:0%"></div>
                        </div>
                        <p class="quote-text">اختر نشاطاً وابدأ جلستك 🌿</p>
                    </div>
                `;

                

                await this.renderQuickGrid();
                await this.updateDailyProgress();

                // Export / Import listeners
                document.getElementById('btn-export-json').onclick = () => Storage.exportJSON();
                const quickBreakBtn = document.getElementById('btn-quick-break');
                if (quickBreakBtn) {
                    quickBreakBtn.onclick = () => UI.showModal('modal-start-break');
                }

                break;
            }

            // ── TIMER ACTIVE (full-screen) ───────────
            case 'timer-active': {
                const act = this.pendingActivity;
                if (!act) { this.renderView('home'); return; }

                // Reset timer for this activity
                this.timer.setActivity(act);
                if (act.duration === 0 || act.isOpen) {
                    this.timer.elapsedTime = 0;
                    this.timer.timeLeft = 0;
                    this.timer.totalTime = 0;
                } else {
                    this.timer.timeLeft = (act.duration || 25) * 60;
                    this.timer.totalTime = this.timer.timeLeft;
                }
                const allGroups = await db.getAllGroups();
                const groups = allGroups.filter(g => !g.archived);
                const lastGroupId = localStorage.getItem('lastSelectedGroupId') || "";
                const isValidGroup = lastGroupId === "" || groups.some(g => String(g.id) === String(lastGroupId));
                const activeIdToSet = isValidGroup ? lastGroupId : "";

                this.timer.activeGroupId = activeIdToSet || null;

                const activeGroup = groups.find(g => String(g.id) === String(activeIdToSet));
                const activeGroupDisplay = activeGroup ? `${activeGroup.emoji} ${activeGroup.name}` : 'بلا تصنيف';
                const activeGroupColor = activeGroup ? activeGroup.color : 'var(--text-muted)';

                const groupsHtml = groups.length > 0 ? `
                    <div class="group-selector-custom" id="group-selector-custom">
                        <button id="btn-toggle-groups" class="btn-toggle-groups" style="--chip-color: ${activeGroupColor}; border-color: ${activeGroupColor}">
                            <span class="btn-toggle-text">${activeGroupDisplay}</span>
                            <span class="btn-toggle-icon">▼</span>
                        </button>
                        <div class="group-chips-popup" id="group-chips-popup">
                            <div class="group-chip ${activeIdToSet === "" ? 'active' : ''}" data-id="" style="border-color: var(--text-muted)">
                                بلا تصنيف
                            </div>
                            ${groups.map(g => `
                                <div class="group-chip ${String(activeIdToSet) === String(g.id) ? 'active' : ''}" data-id="${g.id}" style="border-color:${g.color}; --chip-color:${g.color}">
                                    ${g.emoji} ${g.name}
                                </div>
                            `).join('')}
                        </div>
                    </div>
                ` : '';

                const durationText = (act.duration === 0 || act.isOpen) ? 'جلسة مفتوحة ♾️' : `${act.duration} دقيقة`;
                const svgR = 110;
                main.innerHTML = `
                    <div class="timer-fullscreen">
                        <div class="timer-fs-header">
                            <button class="btn-back" id="btn-back-home">← رجوع</button>
                            <span class="timer-fs-duration">${durationText}</span>
                        </div>

                        <div class="timer-fs-icon">
                            ${act.icon && act.icon.startsWith('<') ? act.icon : `<span style="font-size:5rem">${act.icon || '🥗'}</span>`}
                        </div>

                        <div class="timer-activity-label">${act.title}</div>

                        <div class="timer-circle-container">
                            <svg class="timer-svg" width="260" height="260">
                                <circle class="timer-bg" cx="130" cy="130" r="${svgR}"></circle>
                                <circle class="timer-progress" cx="130" cy="130" r="${svgR}"></circle>
                            </svg>
                            <div class="timer-time">00:00</div>
                        </div>

                        <button class="btn-timer-circle" id="timer-start">
                            <span class="pause-icon">▶</span>
                        </button>

                        ${groupsHtml}

                        <button class="btn-cancel-session" id="btn-cancel-session">⬛ إنهاء الجلسة</button>
                    </div>
                `;

                this.timer.bindElements(main);

                // Auto-start the timer when session opens
                this.timer.start();

                // Back button
                main.querySelector('#btn-back-home').onclick = () => {
                    if (this.timer.isRunning) {
                        if (!confirm('الجلسة قيد التشغيل. هل تريد إيقافها والرجوع؟')) return;
                        this.timer.pause();
                    }
                    this.timer.reset();
                    this.renderView('home');
                };

                // Start/Pause
                main.querySelector('#timer-start').onclick = () => this.timer.toggle();

                // Cancel and save
                main.querySelector('#btn-cancel-session').onclick = () => {
                    if (confirm('هل تريد إنهاء الجلسة الحالية وحفظها؟')) {
                        this.timer.complete();
                    }
                };

                // Group chips toggle
                const toggleBtn = main.querySelector('#btn-toggle-groups');
                const popup = main.querySelector('#group-chips-popup');
                if (toggleBtn && popup) {
                    toggleBtn.onclick = (e) => {
                        e.stopPropagation();
                        popup.classList.toggle('show');
                        toggleBtn.classList.toggle('open');
                    };
                    document.addEventListener('click', (e) => {
                        if (!e.target.closest('#group-selector-custom')) {
                            popup.classList.remove('show');
                            toggleBtn.classList.remove('open');
                        }
                    });

                    // Group chips
                    const chips = main.querySelectorAll('.group-chip');
                    chips.forEach(chip => {
                        chip.onclick = (e) => {
                            e.stopPropagation();
                            chips.forEach(c => c.classList.remove('active'));
                            chip.classList.add('active');
                            this.timer.setGroup(chip.dataset.id || null);
                            localStorage.setItem('lastSelectedGroupId', chip.dataset.id || "");

                            // Update toggle button text and color
                            const chipColor = chip.style.borderColor;
                            const textSpan = toggleBtn.querySelector('.btn-toggle-text');
                            if (textSpan) textSpan.innerHTML = chip.innerHTML;
                            toggleBtn.style.setProperty('--chip-color', chipColor === 'var(--text-muted)' ? 'var(--text-muted)' : chipColor);
                            toggleBtn.style.borderColor = chipColor;

                            // Close popup
                            popup.classList.remove('show');
                            toggleBtn.classList.remove('open');
                        };
                    });
                }

                break;
            }

            // ── TIMER BREAK (full-screen break mode) ──
            case 'timer-break': {
                const minutes = this.breakMinutes || 5;
                const svgR = 110;

                main.innerHTML = `
                    <div class="timer-fullscreen break-mode">
                        <div class="timer-fs-header">
                            <button class="btn-back btn-back-break" id="btn-back-home">← خروج</button>
                            <div class="break-mode-badge">
                                <span class="break-badge-icon">☕</span>
                                <span>وضع الاستراحة</span>
                            </div>
                            <span class="timer-fs-duration break-duration-badge" id="break-badge-time">${minutes} دقيقة</span>
                        </div>

                        <div class="timer-fs-icon break-fs-icon">
                            <span>☕</span>
                        </div>

                        <div class="timer-activity-label break-activity-label">استراحة واستعادة النشاط 🌿</div>

                        <div class="break-info-note">
                            <span class="break-info-icon">💡</span>
                            <span>وقت الاستراحة لا يُحسب ضمن إنجاز التركيز اليومي</span>
                        </div>

                        <div class="timer-circle-container">
                            <svg class="timer-svg" width="260" height="260">
                                <circle class="timer-bg" cx="130" cy="130" r="${svgR}"></circle>
                                <circle class="timer-progress break-progress" cx="130" cy="130" r="${svgR}"></circle>
                            </svg>
                            <div class="timer-time break-time">00:00</div>
                        </div>

                        <button class="btn-timer-circle break-btn-circle" id="timer-start" title="بدء / إيقاف مؤقت">
                            <span class="pause-icon">▶</span>
                        </button>

                        <div class="break-duration-presets">
                            <button class="btn-break-preset ${minutes === 5 ? 'active' : ''}" data-mins="5">5 دقائق</button>
                            <button class="btn-break-preset ${minutes === 10 ? 'active' : ''}" data-mins="10">10 دقائق</button>
                            <button class="btn-break-preset ${minutes === 15 ? 'active' : ''}" data-mins="15">15 دقيقة</button>
                        </div>

                        <button class="btn-cancel-session btn-end-break" id="btn-end-break">⏹️ إنهاء الاستراحة والعودة للعمل</button>
                    </div>
                `;

                this.timer.bindElements(main);
                this.timer.start();

                // Back button
                main.querySelector('#btn-back-home').onclick = () => {
                    if (this.timer.isRunning) {
                        if (!confirm('الاستراحة جارية حالياً. هل تريد الخروج والعودة للرئيسية؟')) return;
                        this.timer.pause();
                    }
                    this.timer.reset();
                    this.timer.isBreakMode = false;
                    this.renderView('home');
                };

                // Start/Pause
                main.querySelector('#timer-start').onclick = () => this.timer.toggle();

                // End break
                main.querySelector('#btn-end-break').onclick = () => {
                    if (confirm('هل تريد إنهاء الاستراحة والعودة للرئيسية؟')) {
                        this.timer.pause();
                        this.timer.reset();
                        this.timer.isBreakMode = false;
                        this.renderView('home');
                    }
                };

                // Presets switching
                main.querySelectorAll('.btn-break-preset').forEach(presetBtn => {
                    presetBtn.onclick = () => {
                        const newMins = parseInt(presetBtn.dataset.mins, 10);
                        if (newMins === this.breakMinutes && this.timer.isRunning) return;
                        this.startBreak(newMins);
                    };
                });

                break;
            }

            // ── ACTIVITIES (Statistics) ───────────────
            case 'activities': {
                fab.classList.add('hidden');
                const rawSessions = await db.getSessions();
                const sessions = rawSessions.filter(s => !s.isBreak && s.type !== 'Break');
                const activities = await db.getAllActivities();

                // Daily average (all time)
                const totalMin = sessions.reduce((s, x) => s + (x.duration || 0), 0);
                const uniqueDays = new Set(sessions.map(s => s.date?.split('T')[0])).size || 1;
                const avgAll = Math.round(totalMin / uniqueDays);

                // Last 7 days stats
                const today = new Date();
                const last7 = Array.from({ length: 7 }, (_, i) => {
                    const d = new Date(today);
                    d.setDate(today.getDate() - i);
                    return d.toISOString().split('T')[0];
                }).reverse();

                const dayLabels = ['الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت', 'الأحد'];
                const dayMins = last7.map(date => {
                    return sessions.filter(s => s.date?.startsWith(date)).reduce((s, x) => s + (x.duration || 0), 0);
                });
                const workDayMins = dayMins.filter(m => m > 0);
                const avg7 = workDayMins.length ? Math.round(workDayMins.reduce((a, b) => a + b, 0) / workDayMins.length) : 0;
                const maxDay = Math.max(...dayMins, 1);

                // Top 3 activities by time
                const activityMap = {};
                const activityCounts = {};
                sessions.forEach(s => {
                    if (!activityMap[s.activityId]) {
                        activityMap[s.activityId] = 0;
                        activityCounts[s.activityId] = 0;
                    }
                    activityMap[s.activityId] += (s.duration || 0);
                    activityCounts[s.activityId]++;
                });
                const top3 = Object.entries(activityMap)
                    .sort((a, b) => b[1] - a[1]).slice(0, 3)
                    .map(([id, min]) => ({
                        act: activities.find(a => a.id == id),
                        min,
                        count: activityCounts[id]
                    }))
                    .filter(x => x.act);

                const fmtMin = m => m < 60 ? `${m} دقيقة` : `${Math.floor(m / 60)}س ${m % 60}د`;

                // Most productive day
                const dailyTotals = {};
                let maxDailyMin = 0;
                let bestDay = null;
                sessions.forEach(s => {
                    const d = s.date?.split('T')[0];
                    if (!d) return;
                    if (!dailyTotals[d]) dailyTotals[d] = 0;
                    dailyTotals[d] += (s.duration || 0);
                    if (dailyTotals[d] > maxDailyMin) {
                        maxDailyMin = dailyTotals[d];
                        bestDay = d;
                    }
                });

                // All days that share the same max score
                const allBestDays = maxDailyMin > 0
                    ? Object.keys(dailyTotals).filter(d => dailyTotals[d] === maxDailyMin)
                    : [];

                let bestDayFormatted = 'لا يوجد بيانات';
                if (bestDay) {
                    const dateObj = new Date(bestDay);
                    bestDayFormatted = dateObj.toLocaleDateString('ar-EG', {
                        weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
                    });
                }

                main.innerHTML = `
                    <div class="view-header">
                        <button class="menu-btn" id="sidebar-toggle">☰</button>
                        <h1>إحصائيات الاستخدام</h1>
                    </div>
                    <div class="stats-page">

                        <!-- Best Day card -->
                        ${maxDailyMin > 0 ? `
                        <div class="stats-card">
                            <div class="stats-card-title">اليوم الأكثر إنجازاً</div>
                            <div class="stats-avg-row" style="border-bottom:none; padding-bottom:0px; padding-top:4px;">
                                <span class="stats-avg-label" style="font-size:0.95rem; color:var(--text-main);">${bestDayFormatted}</span>
                                <span class="stats-avg-val">${maxDailyMin} دقيقة</span>
                            </div>
                            <div style="margin-top:12px; text-align:center;">
                                <button id="btn-show-best-days" class="best-days-btn">
                                    🏆 أفضل 4 أيام إنجازاً
                                </button>
                            </div>
                        </div>
                        ` : ''}


                        <!-- Daily avg card -->

                        <div class="stats-card">
                            <div class="stats-card-title">متوسط إنجازك اليومي</div>
                            <div class="stats-avg-row">
                                <span class="stats-avg-label">منذ بدء استخدام التطبيق</span>
                                <span class="stats-avg-val">${fmtMin(avgAll)}</span>
                            </div>
                            <div class="stats-avg-row">
                                <span class="stats-avg-label">خلال آخر 7 أيام عمل</span>
                                <span class="stats-avg-val">${fmtMin(avg7)}</span>
                            </div>
                            <p class="stats-note">حساب المتوسط لا يشمل الأيام التي لم تستخدم فيها التطبيق.</p>
                        </div>

                        <!-- 7-day bar chart -->
                        <div class="stats-card">
                            <div class="stats-card-title">معدل الإنجاز خلال 7 أيام</div>
                            <div class="bar-chart-container">
                                ${(() => {
                        const t3 = parseInt(localStorage.getItem('rating-slider-3') || '300');

                        return `
                                    <div class="bar-chart">
                                        ${last7.map((date, i) => {
                            const d = new Date(date);
                            const label = dayLabels[d.getDay() === 0 ? 6 : d.getDay() - 1];
                            const mm = d.getMonth() + 1, dd = d.getDate();
                            const mins = dayMins[i];
                            const active = mins > 0;
                            const exceeded = mins > t3;

                            const totalPct = Math.round((mins / t3) * 80);

                            return `
                                            <div class="bar-col">
                                                <div class="bar-val" style="transform: translateY(-${totalPct > 80 ? (totalPct - 80) : 0}%); transition: transform 0.4s ease;">${mins > 0 ? mins : ''}</div>
                                                <div class="bar-wrap" style="position:relative;">
                                                    <div class="bar-fill ${active ? 'active' : ''} ${exceeded ? 'goal-reached' : ''}" 
                                                         style="height:${totalPct}%; position:absolute; bottom:0; width:100%; left:0;">
                                                        ${exceeded ? `<div class="bar-stars">★★★</div>` : ''}
                                                    </div>
                                                </div>
                                                <div class="bar-day">${label}</div>
                                                <div class="bar-date">${mm}/${dd}</div>
                                            </div>`;
                        }).join('')}
                                    </div>
                                    <div class="bar-goal-line"></div>`;
                    })()}
                            </div>
                        </div>

                        <!-- Study Calendar -->
                        ${(() => {
                        const t1 = parseInt(localStorage.getItem('rating-slider-1') || '100');
                        const t2 = parseInt(localStorage.getItem('rating-slider-2') || '200');
                        const t3 = parseInt(localStorage.getItem('rating-slider-3') || '300');

                        // Monthly calendar state (defaults to current month)
                        const calYear = this._calYear ?? today.getFullYear();
                        const calMonth = this._calMonth ?? today.getMonth(); // 0-indexed
                        const isCurrentMonth = calYear === today.getFullYear() && calMonth === today.getMonth();

                        // Earliest month with a session — prevents navigating into empty past
                        const earliestDate = sessions.reduce((min, s) =>
                            s.date && (!min || s.date < min) ? s.date : min, null
                        );
                        const minYear = earliestDate ? new Date(earliestDate.slice(0, 7) + '-01').getFullYear() : today.getFullYear();
                        const minMonth = earliestDate ? new Date(earliestDate.slice(0, 7) + '-01').getMonth() : today.getMonth();
                        const isMinMonth = (calYear < minYear) ||
                            (calYear === minYear && calMonth <= minMonth);

                        const firstDay = new Date(calYear, calMonth, 1);
                        const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
                        const startDow = firstDay.getDay(); // 0=Sun … 6=Sat
                        const monthName = firstDay.toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' });
                        const todayStr = today.toISOString().split('T')[0];

                        // Calculate total minutes for the displayed month
                        const monthPrefix = `${calYear}-${String(calMonth + 1).padStart(2, '0')}`;
                        const totalMonthlyMins = sessions
                            .filter(s => s.date?.startsWith(monthPrefix))
                            .reduce((sum, s) => sum + (s.duration || 0), 0);

                        const intensityOf = (mins) => {
                            if (mins === 0) return 'cal-empty';
                            if (mins < t1) return 'cal-low';
                            if (mins < t2) return 'cal-med';
                            if (mins < t3) return 'cal-high';
                            return 'cal-max';
                        };

                        const starsHtml = (n) => n === 0 ? '' :
                            [1, 2, 3].map(i => `<span class="cal-star ${i <= n ? 'on' : 'off'}">★</span>`).join('');

                        // Build cell HTML
                        let cellsHtml = '';
                        // Empty placeholders before the 1st of the month
                        for (let i = 0; i < startDow; i++) {
                            cellsHtml += `<div class="cal-cell cal-placeholder"></div>`;
                        }
                        // One cell per day
                        for (let d = 1; d <= daysInMonth; d++) {
                            const dateStr = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                            const mins = sessions.filter(s => s.date?.startsWith(dateStr)).reduce((s, x) => s + (x.duration || 0), 0);
                            let stars = 0;
                            if (mins >= t3) stars = 3;
                            else if (mins >= t2) stars = 2;
                            else if (mins >= t1) stars = 1;
                            const isToday = dateStr === todayStr;
                            const isFuture = new Date(calYear, calMonth, d) > today;
                            cellsHtml += `
                            <div class="cal-cell ${isFuture ? 'cal-future' : intensityOf(mins)} ${isToday ? 'cal-today' : ''} ${mins > 0 ? 'cal-clickable' : ''}" 
                                 data-date="${dateStr}"
                                 title="${d}/${calMonth + 1} — ${mins} دقيقة">
                                <div class="cal-date-num">${d}</div>
                                ${mins > 0 ? `<div class="cal-mins">${mins}د</div>` : ''}
                                <div class="cal-stars">${starsHtml(stars)}</div>
                            </div>`;
                        }

                        return `
                        <div class="stats-card">
                            <div class="cal-nav">
                                <button class="cal-nav-btn ${isMinMonth ? 'cal-nav-disabled' : ''}" id="cal-btn-prev" ${isMinMonth ? 'disabled' : ''}>‹ السابق</button>
                                <div class="cal-nav-center" style="display:flex; flex-direction:column; align-items:center; flex:1;">
                                    <span class="cal-nav-title" style="font-size:1.1rem; flex:none;">${monthName}</span>
                                    <span class="cal-month-total" style="font-size:0.82rem; color:var(--accent-color); font-weight:700; margin-top:2px;">
                                        إنجاز الشهر: ${fmtMin(totalMonthlyMins)}
                                    </span>
                                </div>
                                <button class="cal-nav-btn ${isCurrentMonth ? 'cal-nav-disabled' : ''}" id="cal-btn-cur" ${isCurrentMonth ? 'disabled' : ''}>الحالي ›</button>
                            </div>
                            <div class="study-calendar">
                                <div class="cal-day-headers">
                                    ${['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'].map(d =>
                            `<div class="cal-day-hdr">${d}</div>`
                        ).join('')}
                                </div>
                                <div class="cal-grid">${cellsHtml}</div>
                                <div class="cal-legend">
                                    <span class="cal-legend-label">أقل</span>
                                    <div class="cal-legend-dot cal-empty"></div>
                                    <div class="cal-legend-dot cal-low"></div>
                                    <div class="cal-legend-dot cal-med"></div>
                                    <div class="cal-legend-dot cal-high"></div>
                                    <div class="cal-legend-dot cal-max"></div>
                                    <span class="cal-legend-label">أكثر</span>
                                </div>
                            </div>
                        </div>`;
                    })()}

                        <!-- Top activities -->
                        ${top3.length ? `
                        <div class="stats-card">
                            <div class="stats-card-title">خضرواتك المفضلة</div>
                            ${top3.map(({ act, min, count }) => `
                            <div class="top-act-row">
                                <div class="top-act-icon">
                                    ${act.icon && act.icon.startsWith('<') ? act.icon : `<span>${act.icon || '🥗'}</span>`}
                                </div>
                                <div class="top-act-info">
                                    <div class="top-act-name">${act.title}</div>
                                    <div class="top-act-bar-wrap">
                                        <div class="top-act-bar" style="width:${Math.round(min / totalMin * 100)}%"></div>
                                    </div>
                                </div>
                                <span class="top-act-time">${count} جلسة</span>
                            </div>`).join('')}
                        </div>
` : ''}

                        <!-- Monthly Progress Line Chart (Full Width) -->
                        <div class="stats-card" id="monthly-line-chart-card"></div>

                    </div>
                `;
                // ── Calendar navigation ──────────────────
                const btnPrev = main.querySelector('#cal-btn-prev');
                const btnCur = main.querySelector('#cal-btn-cur');
                if (btnPrev) {
                    btnPrev.onclick = () => {
                        let m = (this._calMonth ?? today.getMonth()) - 1;
                        let y = this._calYear ?? today.getFullYear();
                        if (m < 0) { m = 11; y--; }
                        this._calMonth = m;
                        this._calYear = y;
                        this.renderView('activities');
                    };
                }
                if (btnCur) {
                    btnCur.onclick = () => {
                        this._calMonth = today.getMonth();
                        this._calYear = today.getFullYear();
                        this.renderView('activities');
                    };
                }

                // Day details click
                main.querySelectorAll('.cal-cell.cal-clickable').forEach(cell => {
                    cell.onclick = () => this.showDayDetails(cell.dataset.date);
                });

                // Best days popup button
                const btnBestDays = main.querySelector('#btn-show-best-days');
                if (btnBestDays) {
                    btnBestDays.onclick = () => this.showBestDaysPopup(dailyTotals);
                }

                // ── Monthly Line Chart ────────────────────
                this.renderMonthlyLineChart(sessions, main);

                break;
            }

            // ── GROUPS ───────────────────────────────
            case 'groups': {
                fab.classList.remove('hidden');
                const groups = await db.getAllGroups();
                const sessions = await db.getSessions();
                const showArchived = this._showArchivedGroups || false;

                const formatDuration = (min) => {
                    if (min < 60) return `${min}m`;
                    const h = Math.floor(min / 60);
                    const m = min % 60;
                    return m > 0 ? `${h}h, ${m}m` : `${h}h`;
                };

                const groupStats = groups
                    .filter(g => showArchived ? g.archived : !g.archived)
                    .map(g => {
                        const gSessions = sessions.filter(s => s.groupId == g.id);
                        const totalMin = gSessions.reduce((s, x) => s + (x.duration || 0), 0);
                        return { ...g, sessionCount: gSessions.length, totalMin };
                    });

                const archivedCount = groups.filter(g => g.archived).length;

                main.innerHTML = `
                    <div class="view-header">
                        ${showArchived ?
                        `<button class="menu-btn" id="btn-back-groups" title="رجوع">←</button>` :
                        `<button class="menu-btn" id="sidebar-toggle">☰</button>`
                    }
                        <h1>${showArchived ? 'أرشيف المشاريع' : 'المشاريع'}</h1>
                        ${!showArchived && archivedCount > 0 ? `
                        <button class="btn-archive-toggle" id="btn-toggle-archived">
                            📦 الأرشيف (${archivedCount})
                        </button>` : ''}
                    </div>

                    <div class="groups-flat-list" id="groups-list">
                        ${groupStats.length === 0 ? `
                            <div class="groups-empty">
                                <div style="font-size:3rem">📂</div>
                                <p>${showArchived ? 'لا توجد تصنيفات مؤرشفة' : 'لا توجد تصنيفات بعد'}</p>
                                ${!showArchived ? `<p style="font-size:0.82rem; margin-top:6px; color:var(--text-muted)">اضغط + لإضافة تصنيف جديد</p>` : ''}
                            </div>
                        ` : groupStats.map(g => `
                            <div class="group-row" data-id="${g.id}">
                                <div class="group-row-time">${formatDuration(g.totalMin)}</div>
                                <div class="group-row-name">
                                    <span class="group-row-emoji">${g.emoji || '📁'}</span>
                                    ${g.name}
                                </div>
                                <button class="group-menu-btn" data-id="${g.id}" aria-label="خيارات">⋮</button>
                            </div>
                        `).join('')}
                    </div>

                    <!-- Context menu (hidden by default) -->
                    <div class="ctx-menu hidden" id="ctx-menu">
                        <button class="ctx-item" id="ctx-edit">✏️ تعديل الاسم</button>
                        <button class="ctx-item" id="ctx-archive">${showArchived ? '📂 إلغاء الأرشفة' : '📦 أرشفة'}</button>
                        <button class="ctx-item ctx-danger" id="ctx-delete">🗑️ حذف</button>
                    </div>
                `;

                // FAB → add group
                fab.onclick = () => {
                    this.renderGroupColorPicker();
                    UI.showModal('modal-add-group');
                };

                // Toggle archived
                const toggleBtn = main.querySelector('#btn-toggle-archived');
                if (toggleBtn) {
                    toggleBtn.onclick = () => {
                        this._showArchivedGroups = !this._showArchivedGroups;
                        this.renderView('groups');
                    };
                }

                // Back button from archive
                const backBtn = main.querySelector('#btn-back-groups');
                if (backBtn) {
                    backBtn.onclick = () => {
                        this._showArchivedGroups = false;
                        this.renderView('groups');
                    };
                }

                // Context menu logic
                const ctxMenu = main.querySelector('#ctx-menu');
                let activeGroupId = null;

                const closeMenu = () => {
                    ctxMenu.classList.add('hidden');
                    activeGroupId = null;
                };

                // Close on outside click
                document.addEventListener('click', function outsideClose(e) {
                    if (!ctxMenu.contains(e.target) && !e.target.classList.contains('group-menu-btn')) {
                        closeMenu();
                        document.removeEventListener('click', outsideClose);
                    }
                });

                main.querySelectorAll('.group-menu-btn').forEach(btn => {
                    btn.onclick = (e) => {
                        e.stopPropagation();
                        activeGroupId = btn.dataset.id;

                        // Position context menu near the button
                        const rect = btn.getBoundingClientRect();
                        ctxMenu.style.top = `${rect.bottom + window.scrollY + 4}px`;
                        ctxMenu.style.right = `10px`;
                        ctxMenu.classList.remove('hidden');
                    };
                });

                main.querySelector('#ctx-edit').onclick = async () => {
                    const group = groups.find(g => g.id == activeGroupId);
                    if (!group) return closeMenu();
                    const newName = prompt('اسم التصنيف الجديد:', group.name);
                    if (newName && newName.trim()) {
                        await db.updateGroup(activeGroupId, { name: newName.trim() });
                        this.renderView('groups');
                    }
                    closeMenu();
                };

                main.querySelector('#ctx-archive').onclick = async () => {
                    const group = groups.find(g => g.id == activeGroupId);
                    if (!group) return closeMenu();
                    // If we are in archived view, next status is NOT archived (false)
                    // If we are in regular view, next status IS archived (true)
                    const nextStatus = !group.archived;
                    await db.updateGroup(activeGroupId, { archived: nextStatus });
                    closeMenu();
                    this.renderView('groups');
                };

                main.querySelector('#ctx-delete').onclick = async () => {
                    if (confirm('هل تريد حذف هذا التصنيف نهائياً؟')) {
                        await db.deleteGroup(activeGroupId);
                        this.renderView('groups');
                    }
                    closeMenu();
                };

                break;
            }

            // ── SETTINGS ─────────────────────────────
            case 'settings': {
                const autoS = AutoExport.getSettings();
                const autoSupported = AutoExport.isSupported();

                main.innerHTML = `
                    <div class="view-header">
                        <button class="menu-btn" id="sidebar-toggle">☰</button>
                        <h1>إعدادات التطبيق</h1>
                    </div>
                    <div class="settings-page">

                        <div class="settings-section-title">حدد عدد الدقائق لكل تقييم</div>
                        <div class="settings-card">
                            <div class="rating-row">
                                <div class="rating-value" id="val-1">140</div>
                                <input type="range" class="rating-slider" id="slider-1" min="30" max="600" step="10" value="140">
                                <div class="rating-stars">
                                    <span class="star filled">★</span>
                                    <span class="star empty">★</span>
                                    <span class="star empty">★</span>
                                </div>
                            </div>
                            <div class="rating-row">
                                <div class="rating-value" id="val-2">220</div>
                                <input type="range" class="rating-slider" id="slider-2" min="30" max="600" step="10" value="220">
                                <div class="rating-stars">
                                    <span class="star filled">★</span>
                                    <span class="star filled">★</span>
                                    <span class="star empty">★</span>
                                </div>
                            </div>
                            <div class="rating-row">
                                <div class="rating-value" id="val-3">300</div>
                                <input type="range" class="rating-slider" id="slider-3" min="30" max="600" step="10" value="300">
                                <div class="rating-stars">
                                    <span class="star filled">★</span>
                                    <span class="star filled">★</span>
                                    <span class="star filled">★</span>
                                </div>
                            </div>
                        </div>

                        <div class="settings-section-title">النسخ الاحتياطي والبيانات</div>
                        <div class="settings-card">

                            <!-- Default export folder -->
                            <div class="settings-row" style="flex-direction:column; align-items:flex-start; gap:8px;">
                                <span class="settings-row-label">📁 مجلد الحفظ الافتراضي</span>
                                <div style="display:flex; gap:8px; align-items:center; width:100%;">
                                    <input
                                        type="text"
                                        id="export-path-input"
                                        class="export-path-input"
                                        placeholder="مثال: C:\\Users\\...\ أو /home/user/..."
                                        value="${localStorage.getItem('manualExportPath') || ''}"
                                        dir="ltr"
                                    />
                                    ${typeof window.showDirectoryPicker === 'function' ? `
                                    <button class="btn-choose-export-folder" id="btn-choose-export-dir" title="اختر مجلدًا (متاح في Chrome/Edge)">📂</button>
                                    ` : ''}
                                </div>
                                <p class="stats-note" style="margin-top:0;">
                                    ${typeof window.showDirectoryPicker === 'function'
                                        ? '✅ متصفحك يدعم الحفظ المباشر. اضغط 📂 لاختيار مجلد تلقائيًا، أو اكتب المسار يدويًا.'
                                        : '⚠️ متصفحك لا يدعم الحفظ المباشر لمجلد مخصص. اكتب المسار كتذكير وسيظهر عند التصدير.'}
                                </p>
                            </div>
                            <div class="settings-row">
                                <span class="settings-row-label">تصدير البيانات (JSON)</span>
                                <button class="btn-export-json" id="btn-export-json">⬇️ تصدير</button>
                            </div>
                            <div class="settings-row">
                                <span class="settings-row-label">استيراد البيانات</span>
                                <label class="btn-import">
                                    ⬆️ استيراد
                                    <input type="file" id="import-file-input" accept=".json" style="display:none" />
                                </label>
                            </div>
                            
                            ${autoSupported ? `
                            <div class="settings-row">
                                <span class="settings-row-label">نسخ احتياطي يومي تلقائياً</span>
                                <label class="toggle-switch">
                                    <input type="checkbox" id="auto-export-toggle" ${autoS.enabled ? 'checked' : ''} />
                                    <span class="toggle-slider"></span>
                                </label>
                            </div>
                            <div id="folder-selection-area" style="display: ${autoS.enabled ? 'block' : 'none'}">
                                <p id="selected-folder-name">${autoS.folderName || 'لم يتم اختيار مجلد'}</p>
                                <button class="btn-choose-folder" id="btn-choose-folder">📁 اختر المجلد</button>
                                <p class="stats-note">سيتم حفظ نسخة يومية في المجلد المختار عند فتح التطبيق. يتطلب المتصفح إذن الوصول في كل مرة.</p>
                            </div>
                            ` : ''}
                        </div>

                        <div class="settings-section-title">اعدادات التنبيه بانتهاء الجلسة</div>
                        <div class="settings-card">
                            <div class="settings-row">
                                <span class="settings-row-label">صوت الرنين</span>
                                <div class="ring-btns">
                                    <button class="ring-btn" data-val="4">4</button>
                                    <button class="ring-btn" data-val="3">3</button>
                                    <button class="ring-btn" data-val="2">2</button>
                                    <button class="ring-btn" data-val="1">1</button>
                                </div>
                            </div>
                        </div>



                        <div style="text-align: center; margin: 32px 0 16px; color: var(--text-muted); line-height: 1.8; font-size: 0.95rem; font-weight: 600;">
                            <div>Created with 💖 by <a href="https://www.linkedin.com/in/eng-aly-amer/" target="_blank" style="color: var(--accent-color); text-decoration: none;">Aly Amer</a></div>
                            <div> <a href="https://play.google.com/store/apps/details?id=com.ama.psalad&hl=ar&pli=1" target="_blank" style="color: var(--accent-color); text-decoration: none;">سلطة الإنجاز</a> Covered From</div>
                            <div>Thanks Eng . <a href="https://www.youtube.com/alimuhammadali" target="_blank" style="color: var(--accent-color); text-decoration: none;">Ali Mohammed Ali</a></div>
                        </div>

                    </div>
                `;

                // Logic for rating sliders
                const updateTrack = (s) => {
                    const pct = ((+s.value - +s.min) / (+s.max - +s.min)) * 100;
                    s.style.background = `linear-gradient(to right, var(--accent-color) ${pct}%, var(--border-color) ${pct}%)`;
                };
                ['1', '2', '3'].forEach(n => {
                    const sl = document.getElementById(`slider-${n}`);
                    const vl = document.getElementById(`val-${n}`);
                    const saved = localStorage.getItem(`rating-slider-${n}`);
                    if (saved) { sl.value = saved; vl.textContent = saved; }
                    updateTrack(sl);
                    sl.oninput = () => { vl.textContent = sl.value; localStorage.setItem(`rating-slider-${n}`, sl.value); updateTrack(sl); };
                });

                // Ring volume buttons
                const savedRing = localStorage.getItem('ring-volume') || '3';
                document.querySelectorAll('.ring-btn').forEach(btn => {
                    if (btn.dataset.val === savedRing) btn.classList.add('active');
                    btn.onclick = () => {
                        document.querySelectorAll('.ring-btn').forEach(b => b.classList.remove('active'));
                        btn.classList.add('active');
                        localStorage.setItem('ring-volume', btn.dataset.val);
                    };
                });

                // Export / Import listeners
                document.getElementById('btn-export-json').onclick = () => Storage.exportJSON();
                document.getElementById('import-file-input').onchange = async (e) => {
                    if (e.target.files.length > 0) {
                        const success = await Storage.importJSON(e.target.files[0]);
                        if (success) location.reload();
                    }
                };

                // Default export folder — text input (all browsers)
                const pathInput      = document.getElementById('export-path-input');
                const btnChooseExport = document.getElementById('btn-choose-export-dir');
                if (pathInput) {
                    pathInput.onchange = () => {
                        const val = pathInput.value.trim();
                        if (val) localStorage.setItem('manualExportPath', val);
                        else     localStorage.removeItem('manualExportPath');
                    };
                    pathInput.onkeydown = (e) => { if (e.key === 'Enter') pathInput.blur(); };
                }
                // Chrome/Edge: folder picker button fills the text input too
                if (btnChooseExport) {
                    btnChooseExport.onclick = async () => {
                        try {
                            const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
                            await DirHandleDB.saveExportDir(handle);
                            // Store the folder name as the path reminder
                            localStorage.setItem('manualExportDirName', handle.name);
                            localStorage.setItem('manualExportPath', handle.name);
                            if (pathInput) { pathInput.value = handle.name; }
                        } catch { /* user cancelled */ }
                    };
                }

                // Auto Export UI logic
                if (autoSupported) {
                    const toggle = document.getElementById('auto-export-toggle');
                    const folderArea = document.getElementById('folder-selection-area');
                    const btnChoose = document.getElementById('btn-choose-folder');
                    const folderLabel = document.getElementById('selected-folder-name');

                    toggle.onchange = (e) => {
                        const s = AutoExport.getSettings();
                        s.enabled = e.target.checked;
                        AutoExport.saveSettings(s);
                        folderArea.style.display = s.enabled ? 'block' : 'none';
                    };

                    btnChoose.onclick = async () => {
                        try {
                            const handle = await window.showDirectoryPicker();
                            await DirHandleDB.save(handle);
                            const s = AutoExport.getSettings();
                            s.folderName = handle.name;
                            AutoExport.saveSettings(s);
                            folderLabel.textContent = handle.name;
                        } catch (err) { console.error(err); }
                    };
                }

                break;
            }
        }
    }

    // ── MONTHLY LINE CHART ─────────────────────────────────────────
    renderMonthlyLineChart(sessions, main) {
        const card = main.querySelector('#monthly-line-chart-card');
        if (!card) return;

        const today = new Date();
        const lcYear  = this._lcYear  ?? today.getFullYear();
        const lcMonth = this._lcMonth ?? today.getMonth(); // 0-indexed
        const isCurrentMonth = lcYear === today.getFullYear() && lcMonth === today.getMonth();

        // Earliest session month
        const earliestDate = sessions.reduce((min, s) =>
            s.date && (!min || s.date < min) ? s.date : min, null
        );
        const minYear  = earliestDate ? new Date(earliestDate.slice(0,7)+'-01').getFullYear() : today.getFullYear();
        const minMonth = earliestDate ? new Date(earliestDate.slice(0,7)+'-01').getMonth()    : today.getMonth();
        const isMinMonth = (lcYear < minYear) || (lcYear === minYear && lcMonth <= minMonth);

        const daysInMonth = new Date(lcYear, lcMonth + 1, 0).getDate();
        const monthPrefix = `${lcYear}-${String(lcMonth + 1).padStart(2, '0')}`;
        const todayStr    = today.toISOString().split('T')[0];
        const monthName   = new Date(lcYear, lcMonth, 1).toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' });

        // Build per-day data
        const dayData = [];
        for (let d = 1; d <= daysInMonth; d++) {
            const dateStr = `${monthPrefix}-${String(d).padStart(2,'0')}`;
            const mins = sessions
                .filter(s => s.date?.startsWith(dateStr))
                .reduce((sum, s) => sum + (s.duration || 0), 0);
            dayData.push({ day: d, dateStr, mins });
        }

        const totalMins = dayData.reduce((s, d) => s + d.mins, 0);
        const nonZero   = dayData.filter(d => d.mins > 0);
        const maxMins   = Math.max(...dayData.map(d => d.mins), 1);
        const bestDay   = nonZero.length ? nonZero.reduce((a, b) => a.mins > b.mins ? a : b) : null;
        const avgMins   = nonZero.length ? Math.round(totalMins / nonZero.length) : 0;

        const fmtM = m => m < 60 ? `${m}د` : `${Math.floor(m/60)}س${m%60 ? ' '+m%60+'د' : ''}`;

        const arabicMonths = ['يناير','فبراير','مارس','أبريل','مايو','يونيو',
                              'يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];

        // ── SVG chart ───────────────────────────────────────
        const W = 620, H = 200;
        const padL = 40, padR = 16, padT = 20, padB = 36;
        const chartW = W - padL - padR;
        const chartH = H - padT - padB;

        const xOf = d => padL + ((d - 1) / Math.max(daysInMonth - 1, 1)) * chartW;
        const yOf = m => padT + chartH - (m / maxMins) * chartH;

        // Smooth Cardinal Spline helper for continuous, silky-smooth curves
        const smoothPath = (pts) => {
            if (pts.length < 2) return pts.map(p => `${p.x},${p.y}`).join(' ');
            let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
            const tension = 0.18;
            const maxY = padT + chartH;
            for (let i = 0; i < pts.length - 1; i++) {
                const p0 = pts[i === 0 ? 0 : i - 1];
                const p1 = pts[i];
                const p2 = pts[i + 1];
                const p3 = pts[i + 2 < pts.length ? i + 2 : i + 1];

                const cp1x = p1.x + (p2.x - p0.x) * tension;
                let cp1y   = p1.y + (p2.y - p0.y) * tension;
                const cp2x = p2.x - (p3.x - p1.x) * tension;
                let cp2y   = p2.y + (p3.y - p1.y) * tension;

                cp1y = Math.min(cp1y, maxY);
                cp2y = Math.min(cp2y, maxY);

                d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
            }
            return d;
        };

        const pts = dayData.map(d => ({ x: xOf(d.day), y: yOf(d.mins), ...d }));

        // Y-axis Grid lines & Labels — representing actual recorded study times in the month
        const uniqueRecordedMins = Array.from(new Set(dayData.map(d => d.mins))).sort((a, b) => a - b);
        let gridSvg = '';
        let lastY = null;
        uniqueRecordedMins.forEach(val => {
            const y = yOf(val);
            // Prevent text overlapping if two recorded values are extremely close (< 8px)
            if (lastY !== null && Math.abs(lastY - y) < 8 && val !== maxMins && val !== 0) {
                return;
            }
            lastY = y;
            gridSvg += `<line class="lc-grid-line" x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"/>`;
            gridSvg += `<text class="lc-y-label" x="${padL - 6}" y="${(y + 3).toFixed(1)}">${val}</text>`;
        });

        // X-axis labels — every single day
        let xLabelsSvg = '';
        for (let d = 1; d <= daysInMonth; d++) {
            xLabelsSvg += `<text class="lc-x-label" x="${xOf(d)}" y="${H - 8}">${d}</text>`;
        }

        // Line path
        const linePath = smoothPath(pts);

        // Dots (Synchronized with line drawing progress over 2.2 seconds)
        const animDurationMs = 2200;
        let dotsSvg = '';
        dayData.forEach((d, i) => {
            const isToday = d.dateStr === todayStr;
            const cls = isToday ? 'lc-dot today-dot' : (d.mins === 0 ? 'lc-dot zero-dot' : 'lc-dot');
            const r   = isToday ? 5.5 : (d.mins === 0 ? 0 : 3.5);
            const delayMs = Math.round((i / Math.max(daysInMonth - 1, 1)) * animDurationMs * 0.9);
            if (r === 0) return; // skip zero-value dots entirely
            dotsSvg += `<circle
                class="${cls}"
                cx="${xOf(d.day).toFixed(1)}" cy="${yOf(d.mins).toFixed(1)}"
                r="${r}"
                style="animation-delay:${delayMs}ms">
            </circle>`;
        });

        const hasData = totalMins > 0;

        const summaryHtml = `
            <div class="lc-summary">
                <div class="lc-summary-item">
                    <span class="lc-summary-label">أعلى يوم</span>
                    <span class="lc-summary-value">${bestDay ? fmtM(bestDay.mins) : '—'}</span>
                </div>
                <div class="lc-summary-item">
                    <span class="lc-summary-label">إجمالي الشهر</span>
                    <span class="lc-summary-value">${fmtM(totalMins) || '0د'}</span>
                </div>
                <div class="lc-summary-item">
                    <span class="lc-summary-label">المتوسط</span>
                    <span class="lc-summary-value">${avgMins ? fmtM(avgMins) : '—'}</span>
                </div>
            </div>`;

        const chartSvgHtml = hasData ? `
            <div class="line-chart-svg-wrap" id="lc-svg-wrap">
                <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
                    ${gridSvg}
                    ${xLabelsSvg}
                    <g class="lc-guides-group">
                        <line id="lc-guide-h" class="lc-guide-line" x1="0" y1="0" x2="0" y2="0"/>
                        <line id="lc-guide-v" class="lc-guide-line" x1="0" y1="0" x2="0" y2="0"/>
                    </g>
                    <path class="lc-line-path" id="lc-line" d="${linePath}"/>
                    ${dotsSvg}
                </svg>
            </div>` : `
            <div class="lc-empty">
                <div class="lc-empty-icon">📈</div>
                <div class="lc-empty-text">ابدأ أول جلسة مذاكرة ليظهر تقدمك هنا.</div>
            </div>`;

        card.innerHTML = `
            <div class="line-chart-nav">
                <button class="cal-nav-btn ${isMinMonth ? 'cal-nav-disabled' : ''}" id="lc-btn-prev" ${isMinMonth ? 'disabled' : ''}>‹ السابق</button>
                <div class="line-chart-nav-title">
                    <span class="line-chart-nav-month">الإنجاز الشهري</span>
                    <span class="line-chart-subtitle">تطور عدد دقائق الدراسة خلال ${monthName}</span>
                </div>
                <button class="cal-nav-btn ${isCurrentMonth ? 'cal-nav-disabled' : ''}" id="lc-btn-cur" ${isCurrentMonth ? 'disabled' : ''}>الحالي ›</button>
            </div>
            ${summaryHtml}
            ${chartSvgHtml}
        `;

        // ── Navigation ────────────────────────────────────
        const lcBtnPrev = card.querySelector('#lc-btn-prev');
        const lcBtnCur  = card.querySelector('#lc-btn-cur');
        if (lcBtnPrev) {
            lcBtnPrev.onclick = () => {
                let m = (this._lcMonth ?? today.getMonth()) - 1;
                let y = this._lcYear  ?? today.getFullYear();
                if (m < 0) { m = 11; y--; }
                this._lcMonth = m;
                this._lcYear  = y;
                this.renderMonthlyLineChart(sessions, main);
            };
        }
        if (lcBtnCur) {
            lcBtnCur.onclick = () => {
                this._lcMonth = today.getMonth();
                this._lcYear  = today.getFullYear();
                this.renderMonthlyLineChart(sessions, main);
            };
        }

        if (!hasData) return;

        // ── Animate line draw ─────────────────────────────
        requestAnimationFrame(() => {
            const line = card.querySelector('#lc-line');
            if (line) {
                const len = line.getTotalLength();
                line.style.strokeDasharray  = len;
                line.style.strokeDashoffset = len;
                setTimeout(() => {
                    line.style.transition = 'stroke-dashoffset 2.2s cubic-bezier(0.25, 1, 0.5, 1)';
                    line.style.strokeDashoffset = 0;
                }, 60);
            }
        });

        // ── Hover Guide Lines & Dimming Interaction ───────
        const wrap   = card.querySelector('#lc-svg-wrap');
        const guideH = card.querySelector('#lc-guide-h');
        const guideV = card.querySelector('#lc-guide-v');
        if (wrap && guideH && guideV) {
            const dots = card.querySelectorAll('.lc-dot');
            const bottomY = (padT + chartH).toFixed(1);
            const leftX = padL.toFixed(1);

            dots.forEach(dot => {
                const cx = dot.getAttribute('cx');
                const cy = dot.getAttribute('cy');

                const handleEnter = () => {
                    guideV.setAttribute('x1', cx);
                    guideV.setAttribute('y1', cy);
                    guideV.setAttribute('x2', cx);
                    guideV.setAttribute('y2', bottomY);

                    guideH.setAttribute('x1', leftX);
                    guideH.setAttribute('y1', cy);
                    guideH.setAttribute('x2', cx);
                    guideH.setAttribute('y2', cy);

                    dots.forEach(d => d.classList.remove('active-hover'));
                    dot.classList.add('active-hover');
                    wrap.classList.add('has-hover');
                };

                const handleLeave = () => {
                    dot.classList.remove('active-hover');
                    wrap.classList.remove('has-hover');
                };

                dot.addEventListener('mouseenter', handleEnter);
                dot.addEventListener('mouseleave', handleLeave);
                dot.addEventListener('touchstart', (e) => {
                    e.preventDefault();
                    handleEnter();
                }, { passive: false });
                dot.addEventListener('touchend', handleLeave);
            });
        }
    }

    // Render color picker inside add-group modal
    renderGroupColorPicker() {
        const container = document.getElementById('group-color-picker');
        if (!container) return;
        container.innerHTML = GROUP_COLORS.map((c, i) => `
            <div class="color-swatch ${i === 0 ? 'active' : ''}" style="background:${c}" data-color="${c}"></div>
        `).join('');
        document.getElementById('selected-group-color').value = GROUP_COLORS[0];
        container.querySelectorAll('.color-swatch').forEach(sw => {
            sw.onclick = () => {
                container.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('active'));
                sw.classList.add('active');
                document.getElementById('selected-group-color').value = sw.dataset.color;
            };
        });
    }

    async renderQuickGrid() {
        const grid = document.getElementById('quick-salad-grid');
        if (!grid) return;
        const activities = await db.getAllActivities();
        const saladItems = activities
            .filter(a => a.type === 'Salad')
            .sort((a, b) => {
                const durA = a.duration === 0 ? 999999 : a.duration;
                const durB = b.duration === 0 ? 999999 : b.duration;
                return durA - durB;
            });

        grid.innerHTML = saladItems.map(veg => {
            const isZero = veg.duration === 0;
            const timeLabel = isZero ? '∞' : veg.duration;
            return `
            <div class="veg-card ${isZero ? 'open-session-card' : ''}" data-id="${veg.id}">
                <div class="veg-icon-container">
                    ${veg.icon && veg.icon.startsWith('<') ? veg.icon : `<span style="font-size:3rem">${veg.icon || '🥗'}</span>`}
                </div>
                <div class="veg-time-label time-${veg.duration}">${timeLabel}</div>
            </div>
            `;
        }).join('');

        grid.querySelectorAll('.veg-card').forEach(card => {
            card.onclick = () => {
                const activity = activities.find(a => a.id == card.dataset.id);
                if (!activity) return;
                this.pendingActivity = activity;
                // Update nav active
                document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
                this.renderView('timer-active');
            };
        });
    }

    async renderActivitiesList() {
        const activities = await db.getAllActivities();
        const container = document.getElementById('activities-grid');
        if (!container) return;
        if (activities.length === 0) {
            container.innerHTML = `<p style="text-align:center; color:var(--text-muted); padding:30px;">لا توجد أنشطة بعد</p>`;
            return;
        }
        container.innerHTML = activities.map(a => `
            <div class="activity-item" data-id="${a.id}" style="cursor:pointer;">
                <div style="display:flex; align-items:center; gap:14px;">
                    <span style="font-size:1.5rem;">${a.icon && !a.icon.startsWith('<') ? a.icon : '🥗'}</span>
                    <div>
                        <div style="font-weight:700;">${a.title}</div>
                        <div style="font-size:0.8rem; color:var(--text-muted);">${a.type || 'Activity'} · ${a.duration || 25} دقيقة</div>
                    </div>
                </div>
                <div class="activity-time">${Math.round(a.totalTimeSpent || 0)}m</div>
            </div>
        `).join('');

        container.querySelectorAll('.activity-item').forEach(item => {
            item.onclick = () => {
                const activity = activities.find(a => a.id == item.dataset.id);
                if (!activity) return;
                this.pendingActivity = activity;
                document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
                this.renderView('timer-active');
            };
        });
    }

    async renderStats() {
        const activities = await db.getAllActivities();
        const rawSessions = await db.getSessions();
        const sessions = rawSessions.filter(s => !s.isBreak && s.type !== 'Break');
        const totalMin = sessions.reduce((s, x) => s + (x.duration || 0), 0);
        const summary = document.getElementById('stats-summary');
        if (summary) {
            summary.innerHTML = `
                <div class="stat-item"><div class="stat-value">${totalMin}m</div><div class="stat-label">إجمالي الوقت</div></div>
                <div class="stat-item"><div class="stat-value">${activities.length}</div><div class="stat-label">الأنشطة</div></div>
                <div class="stat-item"><div class="stat-value">${sessions.length}</div><div class="stat-label">الجلسات</div></div>
            `;
        }
    }

    async updateDailyProgress() {
        try {
            const rawSessions = await db.getSessions();
            const sessions = rawSessions.filter(s => !s.isBreak && s.type !== 'Break');
            const today = new Date().toISOString().split('T')[0];
            const dailyMin = sessions
                .filter(s => s.date && s.date.startsWith(today))
                .reduce((sum, s) => sum + (s.duration || 0), 0);

            // قراءة حدود النجوم من الإعدادات
            const t1 = parseInt(localStorage.getItem('rating-slider-1') || '100');
            const t2 = parseInt(localStorage.getItem('rating-slider-2') || '200');
            const t3 = parseInt(localStorage.getItem('rating-slider-3') || '300');

            // حساب عدد النجوم المستحقة
            let earned = 0;
            if (dailyMin >= t3) earned = 3;
            else if (dailyMin >= t2) earned = 2;
            else if (dailyMin >= t1) earned = 1;

            // تحديث شريط التقدم (الـ 100% = الهدف الثلاثي t3)
            const fill = document.getElementById('daily-progress-fill');
            const text = document.getElementById('daily-min');
            if (fill && text) {
                fill.style.width = `${Math.min((dailyMin / t3) * 100, 100)}%`;
                text.textContent = dailyMin;
            }

            // تحديث النجوم في الصفحة الرئيسية
            const starsEl = document.querySelector('.stars-container');
            if (starsEl) {
                starsEl.innerHTML = [1, 2, 3].map(i =>
                    `<span class="star ${i <= earned ? 'filled' : 'empty'}">★</span>`
                ).join('');
            }
        } catch (e) { }
    }

    startBreak(minutes = 5) {
        this.pendingActivity = null;
        this.breakMinutes = minutes;
        this.timer.setBreak(minutes);
        this.renderView('timer-break');
    }

    onSessionComplete(duration, name) {
        // Show a nice completion banner with break options
        const main = document.getElementById('main-content');
        const banner = document.createElement('div');
        banner.className = 'completion-banner';
        banner.innerHTML = `
            <div class="completion-content">
                <div style="font-size:3rem">🎉</div>
                <div class="completion-title">أحسنت!</div>
                <div class="completion-sub">أنهيت ${duration} دقيقة تركيز على "${name}"</div>

                <div class="break-prompt-box">
                    <div class="break-prompt-header">
                        <span class="break-prompt-icon">☕</span>
                        <span>حان وقت الاستراحة!</span>
                    </div>
                    <p class="break-prompt-desc">اختر مدة الاستراحة لإعادة شحن طاقتك وتجديد نشاطك:</p>
                    <div class="break-quick-buttons">
                        <button class="btn-break-choice" data-mins="5">
                            <span class="break-choice-time">5</span>
                            <span class="break-choice-unit">دقائق</span>
                            <span class="break-choice-desc">استراحة خفيفة</span>
                        </button>
                        <button class="btn-break-choice" data-mins="10">
                            <span class="break-choice-time">10</span>
                            <span class="break-choice-unit">دقائق</span>
                            <span class="break-choice-desc">استراحة متوسطة</span>
                        </button>
                        <button class="btn-break-choice" data-mins="15">
                            <span class="break-choice-time">15</span>
                            <span class="break-choice-unit">دقيقة</span>
                            <span class="break-choice-desc">استراحة طويلة</span>
                        </button>
                    </div>
                </div>

                <button class="btn-skip-break" id="btn-done">
                    تخطي الاستراحة والعودة للرئيسية ←
                </button>
            </div>
        `;
        main.appendChild(banner);
        setTimeout(() => banner.classList.add('show'), 50);

        // Break options clicked
        banner.querySelectorAll('.btn-break-choice').forEach(btn => {
            btn.onclick = () => {
                const mins = parseInt(btn.dataset.mins, 10);
                banner.classList.remove('show');
                setTimeout(() => banner.remove(), 300);
                this.timer.reset();
                this.pendingActivity = null;
                this.startBreak(mins);
            };
        });

        // Skip break
        banner.querySelector('#btn-done').onclick = () => {
            banner.classList.remove('show');
            setTimeout(() => banner.remove(), 300);
            this.timer.reset();
            this.pendingActivity = null;
            this.renderView('home');
        };
    }

    onBreakComplete(duration) {
        const main = document.getElementById('main-content');
        const banner = document.createElement('div');
        banner.className = 'completion-banner break-completion-banner';
        banner.innerHTML = `
            <div class="completion-content break-completion-card">
                <div class="break-banner-icon">🌿</div>
                <div class="completion-title break-banner-title">انتهت الاستراحة!</div>
                <div class="completion-sub">أحسنت بأخذ قسط من الراحة (${duration} دقائق).<br>أنت الآن بكامل طاقتك لبدء جلسة جديدة! ✨</div>
                <div class="break-constraint-badge">
                    <span>🛡️ لم يُحسب هذا الوقت ضمن إحصائيات تركيزك اليومي</span>
                </div>
                <button class="btn-primary btn-start-focus" id="btn-back-to-focus" style="margin-top:20px; width:100%;">
                    🥗 بدء جلسة تركيز جديدة
                </button>
            </div>
        `;
        main.appendChild(banner);
        setTimeout(() => banner.classList.add('show'), 50);

        banner.querySelector('#btn-back-to-focus').onclick = () => {
            banner.classList.remove('show');
            setTimeout(() => banner.remove(), 300);
            this.timer.reset();
            this.timer.isBreakMode = false;
            this.pendingActivity = null;
            this.renderView('home');
        };
    }

    async showDayDetails(dateStr) {
        const rawSessions = await db.getSessions();
        const sessions = rawSessions.filter(s => !s.isBreak && s.type !== 'Break');
        const activities = await db.getAllActivities();
        const groups = await db.getAllGroups();

        const daySessions = sessions.filter(s => s.date && s.date.startsWith(dateStr));
        if (daySessions.length === 0) {
            UI.hideModal();
            if (this.currentView === 'activities') {
                this.renderView('activities');
            }
            return;
        }

        const totalMin = daySessions.reduce((sum, s) => sum + (s.duration || 0), 0);
        const dateObj = new Date(dateStr + 'T00:00:00');
        const formattedDate = dateObj.toLocaleDateString('ar-EG', {
            weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
        });

        const t1 = parseInt(localStorage.getItem('rating-slider-1') || '100');
        const t2 = parseInt(localStorage.getItem('rating-slider-2') || '200');
        const t3 = parseInt(localStorage.getItem('rating-slider-3') || '300');
        let earned = 0;
        if (totalMin >= t3) earned = 3;
        else if (totalMin >= t2) earned = 2;
        else if (totalMin >= t1) earned = 1;

        const starsHtml = (n) => n === 0 ? '' :
            [1, 2, 3].map(i => `<span class="cal-star ${i <= n ? 'on' : 'off'}">★</span>`).join('');

        document.getElementById('day-details-title').textContent = formattedDate;

        document.getElementById('day-details-summary').innerHTML = `
            <div class="day-stats-grid">
                <div class="day-stat-big">
                    <div class="val">${totalMin}د</div>
                    <div class="lbl">إجمالي الوقت</div>
                </div>
                <div class="day-stat-big">
                    <div class="val">${daySessions.length}</div>
                    <div class="lbl">جلسات اليوم</div>
                </div>
                <div class="day-stat-big">
                    <div class="val">${starsHtml(earned)}</div>
                    <div class="lbl">التقييم</div>
                </div>
            </div>
        `;

        document.getElementById('day-details-list').innerHTML = `
            <div class="session-history-title">الجلسات المكتملة</div>
            ${daySessions.reverse().map(s => {
            const act = activities.find(a => a.id == s.activityId);
            const group = groups.find(g => g.id == s.groupId);
            const icon = act?.icon && act.icon.startsWith('<') ? act.icon : `<span>${act?.icon || '🥗'}</span>`;
            return `
                <div class="session-item-detail" data-id="${s.id}" data-group-id="${s.groupId || ''}" style="cursor: pointer;">
                    <div class="session-icon">${icon}</div>
                    <div class="session-info">
                        <div class="session-name">${act?.title || 'نشاط محذوف'}</div>
                        <div class="session-meta">
                            ${group ? `<span class="session-group-chip" style="--chip-color: ${group.color}">${group.emoji} ${group.name}</span>` : '<span class="session-group-chip" style="--chip-color: #777">📁 بلا تصنيف</span>'}
                        </div>
                    </div>
                    <div class="session-duration">${s.duration}د</div>
                    <button class="btn-delete-session" data-id="${s.id}" title="حذف الجلسة" aria-label="حذف">✕</button>
                </div>
            `;
        }).join('')}
        `;

        document.querySelectorAll('.session-item-detail').forEach(item => {
            item.onclick = (e) => {
                if (e.target.closest('.btn-delete-session')) return;
                this.renderSelectGroupModal(item.dataset.id, item.dataset.groupId, dateStr);
            };
        });

        document.querySelectorAll('.btn-delete-session').forEach(btn => {
            btn.onclick = async (e) => {
                e.stopPropagation();
                if (confirm('هل أنت تأكد من حذف هذه الجلسة؟')) {
                    await db.deleteSession(btn.dataset.id);
                    await this.updateDailyProgress();
                    await this.showDayDetails(dateStr);
                    if (this.currentView === 'activities') {
                        this.renderView('activities');
                    }
                }
            };
        });

        UI.showModal('modal-day-details');
    }

    showBestDaysPopup(dailyTotals) {
        const container = document.getElementById('best-days-list');
        if (!container) return;

        const fmtMin = m => m < 60 ? `${m} دقيقة` : `${Math.floor(m / 60)}س ${m % 60}د`;

        // Sort all days by minutes descending, take top 10
        const top10 = Object.entries(dailyTotals)
            .filter(([, mins]) => mins > 0)
            .sort(([, a], [, b]) => b - a)
            .slice(0, 4);

        if (top10.length === 0) {
            container.innerHTML = `<p class="stats-note" style="text-align:center;">لا توجد بيانات</p>`;
        } else {
            container.innerHTML = top10.map(([dateStr, mins], idx) => {
                const dateObj = new Date(dateStr + 'T00:00:00');
                const formattedDate = dateObj.toLocaleDateString('ar-EG', {
                    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
                });
                const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `<span class="best-day-rank">${idx + 1}</span>`;
                return `
                <div class="best-day-item">
                    <span class="best-day-medal">${medal}</span>
                    <div class="best-day-info">
                        <div class="best-day-date">${formattedDate}</div>
                    </div>
                    <span class="best-day-mins">${fmtMin(mins)}</span>
                </div>`;
            }).join('');
        }

        UI.showModal('modal-best-days');
    }

    async renderSelectGroupModal(sessionId, currentGroupId, dateStr) {
        const groups = await db.getAllGroups();
        const container = document.getElementById('select-group-list');
        if (!container) return;

        // No Group option
        const noGroupHtml = `
            <button class="select-group-btn ${!currentGroupId ? 'selected' : ''}" data-id="null">
                <span class="group-selection-emoji">📁</span>
                <span class="group-selection-name">بلا تصنيف</span>
                <div class="group-selection-color" style="--dot-color: #777; background: #777"></div>
            </button>
        `;

        // Delete session option button
        const deleteBtnHtml = `
            <button class="select-group-btn btn-danger-option" id="btn-modal-delete-session" style="margin-top: 14px; border-color: rgba(229,57,53,0.4); background: rgba(229,57,53,0.1); color: var(--danger-color);">
                <span class="group-selection-emoji">🗑️</span>
                <span class="group-selection-name" style="font-weight: 700;">حذف الجلسة</span>
            </button>
        `;

        container.innerHTML = noGroupHtml + groups.map(g => `
            <button class="select-group-btn ${currentGroupId == g.id ? 'selected' : ''}" data-id="${g.id}">
                <span class="group-selection-emoji">${g.emoji || '📁'}</span>
                <span class="group-selection-name">${g.name}</span>
                <div class="group-selection-color" style="--dot-color: ${g.color}; background: ${g.color}"></div>
            </button>
        `).join('') + deleteBtnHtml;

        container.querySelectorAll('.select-group-btn:not(#btn-modal-delete-session)').forEach(btn => {
            btn.onclick = async () => {
                const newGroupId = btn.dataset.id === 'null' ? null : Number(btn.dataset.id);
                await db.updateSession(sessionId, { groupId: newGroupId });

                // Refresh views
                await this.showDayDetails(dateStr);
                this.renderView('activities');

                // Switch back modal after a slight delay for better UX
                setTimeout(() => {
                    UI.showModal('modal-day-details');
                }, 100);
            };
        });

        const deleteBtn = container.querySelector('#btn-modal-delete-session');
        if (deleteBtn) {
            deleteBtn.onclick = async () => {
                if (confirm('هل أنت تأكد من حذف هذه الجلسة؟')) {
                    await db.deleteSession(sessionId);
                    await this.updateDailyProgress();
                    UI.hideModal();
                    await this.showDayDetails(dateStr);
                    if (this.currentView === 'activities') {
                        this.renderView('activities');
                    }
                }
            };
        }

        UI.showModal('modal-select-group');
    }

    registerServiceWorker() {
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('service-worker.js')
                .then(() => console.log('SW OK'))
                .catch(() => { });
        }
    }
}

document.addEventListener('DOMContentLoaded', () => {
    window.saladApp = new App();

    // Debug helper: change speed in console (e.g., setSpeed(20))
    window.setSpeed = (factor) => {
        saladApp.timer.speedFactor = factor;
        if (saladApp.timer.isRunning) {
            saladApp.timer.pause();
            saladApp.timer.start();
        }
        console.log(`🚀 السرعة الحالية: ${factor} أضعاف`);
    };
});
