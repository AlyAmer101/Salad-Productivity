import { db } from './db.js';
import { UI } from './ui.js';
import { Timer } from './timer.js';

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
    { title: 'أفوكادو', duration: 40, icon: icons.avocado, type: 'Salad' }
];

class App {
    constructor() {
        this.currentView = 'timer';
        this.timer = null;
        this.init();
    }

    async init() {
        await db.init();
        await this.seedData();
        this.timer = new Timer();
        this.setupEventListeners();
        this.renderView('timer');
        this.registerServiceWorker();
    }

    async seedData() {
        const existing = await db.getAllActivities();
        if (existing.length === 0) {
            for (const veg of vegetables) {
                await db.addActivity(veg);
            }
        } else {
            // تحديث الأيقونات للخضروات الموجودة
            const saladItems = existing.filter(a => a.type === 'Salad');
            for (const veg of vegetables) {
                const match = saladItems.find(a => a.title === veg.title);
                if (match && match.icon !== veg.icon) {
                    await db.updateActivity({ ...match, icon: veg.icon });
                }
            }
        }
    }

    setupEventListeners() {
        document.querySelectorAll('.nav-item').forEach(item => {
            item.onclick = () => {
                const view = item.dataset.view;
                this.renderView(view);
                document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
                item.classList.add('active');

                const sidebar = document.querySelector('.sidebar');
                if (sidebar) sidebar.classList.remove('active');
            };
        });

        // FAB
        const fab = document.getElementById('global-fab');
        fab.onclick = () => UI.showModal('modal-add-activity');

        // Sidebar Toggle
        document.addEventListener('click', (e) => {
            if (e.target.id === 'sidebar-toggle') {
                const sidebar = document.querySelector('.sidebar');
                sidebar.classList.toggle('active');
            }
        });

        // Add Activity Form
        document.getElementById('form-add-activity').onsubmit = async (e) => {
            e.preventDefault();
            const formData = new FormData(e.target);
            await db.addActivity({
                title: formData.get('title'),
                type: formData.get('type'),
                icon: formData.get('icon') || '🥗'
            });
            UI.hideModal();
            e.target.reset();
            if (this.currentView === 'activities') this.renderActivities();
        };

        document.getElementById('modal-container').onclick = (e) => {
            if (e.target.id === 'modal-container') UI.hideModal();
        };

        window.addEventListener('session-complete', () => {
            if (this.currentView === 'activities') this.renderActivities();
            this.updateDailyProgress();
        });
    }

    async renderView(view) {
        this.currentView = view;
        const main = document.getElementById('main-content');
        const fab = document.getElementById('global-fab');
        main.innerHTML = '';
        fab.classList.add('hidden');

        // Header
        const headerTitle = view === 'timer' ? 'الأحد، ٢٢ يوليو ٢٠٢٦' :
            view === 'activities' ? 'أنشطة ومشروعات' :
                view === 'groups' ? 'التصنيفات' : 'إعدادات التطبيق';

        main.innerHTML = `
            <div class="view-header">
                <button class="menu-btn" id="sidebar-toggle">☰</button>
                <h1>${headerTitle}</h1>
            </div>
        `;

        switch (view) {
            case 'timer':
                main.innerHTML += `
                    <div id="quick-salad-grid" class="quick-salad-grid">
                        <!-- Potatoes/Salads injected here -->
                    </div>

                    <div id="timer-view">
                        <div class="timer-label" style="margin-bottom: 10px; font-size: 1.2rem; font-weight: bold; color: var(--text-muted);">ابدأ النشاط</div>
                        <div class="timer-circle-container">
                            <svg class="timer-svg" width="280" height="280">
                                <circle class="timer-bg" cx="140" cy="140" r="130"></circle>
                                <circle class="timer-progress" cx="140" cy="140" r="130" style="stroke-dashoffset: 0;"></circle>
                            </svg>
                            <div class="timer-time">15:00</div>
                        </div>
                        <div style="margin-top: 20px;">
                             <button class="btn-primary" id="timer-start" style="padding: 10px 30px; border-radius: 20px; background: var(--timer-color); color: white; border: none; font-weight: bold; cursor: pointer;">بدء الجلسة</button>
                        </div>
                    </div>

                    <div class="bottom-status">
                        <div class="status-info">
                            <div class="stars-container">★ ★ ★</div>
                            <div class="achievement-text">إنجاز اليوم: <span id="daily-min">0</span> دقيقة</div>
                            <div class="salad-icon">🥗</div>
                        </div>
                        <div class="progress-track">
                            <div id="daily-progress-fill" class="progress-fill" style="width: 0%;"></div>
                        </div>
                        <p class="quote-text">الزيتون والليمون يساعدان على هضم المهام الصعبة</p>
                    </div>
                `;

                this.renderQuickGrid();
                this.updateDailyProgress();

                this.timer.elements = {
                    time: main.querySelector('.timer-time'),
                    progress: main.querySelector('.timer-progress'),
                    startBtn: main.querySelector('#timer-start'),
                    activityLabel: main.querySelector('.timer-label'),
                };
                this.timer.updateDisplay();

                main.querySelector('#timer-start').onclick = () => this.timer.toggle();
                break;

            case 'activities':
                fab.classList.remove('hidden');
                main.innerHTML += `
                    <div id="stats-summary" style="padding: 10px;"></div>
                    <div id="activities-grid" style="margin-top: 10px;"></div>
                `;
                this.renderActivities();
                this.renderStats();
                break;

            case 'settings':
                main.innerHTML += `
                    <div class="settings-page">

                        <!-- قسم التقييمات -->
                        <div class="settings-section-title">حدد عدد الدقائق لكل تقييم</div>
                        <div class="settings-card">
                            <div class="rating-row">
                                <div class="rating-stars">
                                    <span class="star filled">★</span>
                                    <span class="star empty">★</span>
                                    <span class="star empty">★</span>
                                </div>
                                <input type="range" class="rating-slider" id="slider-1"
                                    min="30" max="600" step="10" value="100">
                                <div class="rating-value" id="val-1">100</div>
                            </div>
                            <div class="rating-row">
                                <div class="rating-stars">
                                    <span class="star filled">★</span>
                                    <span class="star filled">★</span>
                                    <span class="star empty">★</span>
                                </div>
                                <input type="range" class="rating-slider" id="slider-2"
                                    min="30" max="600" step="10" value="200">
                                <div class="rating-value" id="val-2">200</div>
                            </div>
                            <div class="rating-row">
                                <div class="rating-stars">
                                    <span class="star filled">★</span>
                                    <span class="star filled">★</span>
                                    <span class="star filled">★</span>
                                </div>
                                <input type="range" class="rating-slider" id="slider-3"
                                    min="30" max="600" step="10" value="300">
                                <div class="rating-value" id="val-3">300</div>
                            </div>
                        </div>

                        <!-- قسم التنبيهات -->
                        <div class="settings-section-title">اعدادات التنبيه بانتهاء الجلسة</div>
                        <div class="settings-card">
                            <!-- صوت الرنين -->
                            <div class="settings-row">
                                <span class="settings-row-label">صوت الرنين</span>
                                <div class="ring-btns">
                                    <button class="ring-btn" data-val="1" title="نغمة 1">1</button>
                                    <button class="ring-btn" data-val="2" title="نغمة 2">2</button>
                                    <button class="ring-btn" data-val="3" title="نغمة 3">3</button>
                                    <button class="ring-btn" data-val="4" title="نغمة 4">4</button>
                                </div>
                            </div>
                            <div class="ring-preview-hint">اضغط أي نغمة لمعاينتها • المحددة هي الافتراضية</div>
                        </div>

                        <!-- زر مسح البيانات -->
                        <div class="settings-card danger-card">
                            <button class="btn-danger-full" onclick="if(confirm('هل أنت متأكد من مسح كل البيانات؟')) { localStorage.clear(); indexedDB.deleteDatabase('SaladProductivityDB'); location.reload(); }">
                                🗑️ مسح كل البيانات
                            </button>
                        </div>

                    </div>
                `;

                // تفعيل Sliders
                const updateSliderTrack = (slider) => {
                    const min = +slider.min, max = +slider.max, val = +slider.value;
                    const pct = ((val - min) / (max - min)) * 100;
                    slider.style.background = `linear-gradient(to right, var(--accent-color) ${pct}%, var(--border-color) ${pct}%)`;
                };
                ['1', '2', '3'].forEach(n => {
                    const slider = document.getElementById(`slider-${n}`);
                    const valEl = document.getElementById(`val-${n}`);
                    const saved = localStorage.getItem(`rating-slider-${n}`);
                    if (saved) { slider.value = saved; valEl.textContent = saved; }
                    updateSliderTrack(slider);
                    slider.oninput = () => {
                        valEl.textContent = slider.value;
                        localStorage.setItem(`rating-slider-${n}`, slider.value);
                        updateSliderTrack(slider);
                    };
                });

                // تفعيل أزرار الرنين مع معاينة الصوت
                const savedRing = localStorage.getItem('ring-tone') || '1';
                document.querySelectorAll('.ring-btn').forEach(btn => {
                    if (btn.dataset.val === savedRing) btn.classList.add('active');
                    else btn.classList.remove('active');
                    btn.onclick = () => {
                        document.querySelectorAll('.ring-btn').forEach(b => b.classList.remove('active'));
                        btn.classList.add('active');
                        localStorage.setItem('ring-tone', btn.dataset.val);
                        playRingTone(parseInt(btn.dataset.val));
                    };
                });
                break;
        }
    }

    async renderQuickGrid() {
        const grid = document.getElementById('quick-salad-grid');
        const activities = await db.getAllActivities();
        const saladItems = activities.filter(a => a.type === 'Salad').slice(0, 9);

        grid.innerHTML = saladItems.map(veg => `
            <div class="veg-card" onclick="document.dispatchEvent(new CustomEvent('quick-start', {detail: ${veg.id}}))">
                <div class="veg-icon-container">${veg.icon}</div>
                <div class="veg-time-label time-${veg.duration}">${veg.duration}</div>
            </div>
        `).join('');

        document.addEventListener('quick-start', async (e) => {
            const id = e.detail;
            const activity = activities.find(a => a.id == id);
            this.timer.setActivity(activity);
            this.timer.timeLeft = (activity.duration || 25) * 60;
            this.timer.totalTime = this.timer.timeLeft;
            this.timer.updateDisplay();
            this.timer.start();
        }, { once: true });
    }

    async updateDailyProgress() {
        const sessions = await db.getSessions();
        const today = new Date().toISOString().split('T')[0];
        const dailyMinutes = sessions
            .filter(s => s.date.startsWith(today))
            .reduce((sum, s) => sum + (s.duration || 0), 0);

        // قراءة حدود النجوم من الـ settings
        const t1 = parseInt(localStorage.getItem('rating-slider-1') || '100');
        const t2 = parseInt(localStorage.getItem('rating-slider-2') || '200');
        const t3 = parseInt(localStorage.getItem('rating-slider-3') || '300');
        const maxTarget = t3;

        // حساب عدد النجوم المستحقة
        let earnedStars = 0;
        if (dailyMinutes >= t3) earnedStars = 3;
        else if (dailyMinutes >= t2) earnedStars = 2;
        else if (dailyMinutes >= t1) earnedStars = 1;

        const fill = document.getElementById('daily-progress-fill');
        const text = document.getElementById('daily-min');
        const starsEl = document.querySelector('.stars-container');

        if (fill && text) {
            const percent = Math.min((dailyMinutes / maxTarget) * 100, 100);
            fill.style.width = `${percent}%`;
            text.textContent = dailyMinutes;

            // تحديث علامات النجوم على البار
            const m1 = ((t1 / maxTarget) * 100).toFixed(1);
            const m2 = ((t2 / maxTarget) * 100).toFixed(1);
            fill.style.setProperty('--m1', m1 + '%');
            fill.style.setProperty('--m2', m2 + '%');

            // تحديث علامات الـ milestone
            const track = document.querySelector('.progress-track');
            if (track) {
                let m = track.querySelector('.progress-milestones');
                if (!m) {
                    m = document.createElement('div');
                    m.className = 'progress-milestones';
                    track.appendChild(m);
                }
                m.innerHTML = `
                    <span class="milestone" style="left:${m1}%" title="${t1}د">⭐</span>
                    <span class="milestone" style="left:${m2}%" title="${t2}د">⭐</span>
                    <span class="milestone" style="left:100%" title="${t3}د">⭐</span>
                `;
            }
        }

        // تحديث النجوم في الصفحة الرئيسية
        if (starsEl) {
            const allStars = ['★', '★', '★'];
            starsEl.innerHTML = allStars.map((s, i) =>
                `<span class="home-star ${i < earnedStars ? 'earned' : 'unearned'}">${s}</span>`
            ).join('');
        }
    }

    async showActivitySelector() {
        UI.showModal('modal-select-activity');
        const activities = await db.getAllActivities();
        const searchInput = document.getElementById('activity-search');
        const renderList = (filter = '') => {
            const filtered = activities.filter(a => a.title.toLowerCase().includes(filter.toLowerCase()));
            UI.renderActivities(filtered, 'activity-select-list', (id) => {
                const activity = activities.find(a => a.id == id);
                this.timer.setActivity(activity);
                this.timer.timeLeft = (activity.duration || 25) * 60;
                this.timer.totalTime = this.timer.timeLeft;
                this.timer.updateDisplay();
                UI.hideModal();
            });
        };
        renderList();
        searchInput.oninput = (e) => renderList(e.target.value);
    }

    async renderActivities() {
        const activities = await db.getAllActivities();
        UI.renderActivities(activities, 'activities-grid', (id) => {
            const activity = activities.find(a => a.id == id);
            this.timer.setActivity(activity);
            this.timer.timeLeft = (activity.duration || 25) * 60;
            this.timer.totalTime = this.timer.timeLeft;
            this.renderView('timer');
        });
    }

    async renderStats() {
        const activities = await db.getAllActivities();
        const sessions = await db.getSessions();
        const totalMinutes = sessions.reduce((sum, s) => sum + (s.duration || 0), 0);
        const summary = document.getElementById('stats-summary');
        if (summary) {
            summary.innerHTML = `
                <div class="stat-item"><div class="stat-value">${totalMinutes}m</div><div class="stat-label">Total Time</div></div>
                <div class="stat-item"><div class="stat-value">${activities.length}</div><div class="stat-label">Projects</div></div>
                <div class="stat-item"><div class="stat-value">${sessions.length}</div><div class="stat-label">Sessions</div></div>
            `;
        }
    }

    registerServiceWorker() {
        if ('serviceWorker' in navigator) {
            window.addEventListener('load', () => {
                navigator.serviceWorker.register('service-worker.js')
                    .then(reg => console.log('SW Registered'))
                    .catch(err => console.log('SW Failed', err));
            });
        }
    }
}

// ─── نغمات الرنين بالـ Web Audio API ───────────────────────────────
function playRingTone(tone) {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const now = ctx.currentTime;

    const patterns = {
        1: [ // نغمة بسيطة: نبضة واحدة
            { freq: 880, start: 0, dur: 0.15, vol: 0.6, type: 'sine' },
            { freq: 1046, start: 0.2, dur: 0.15, vol: 0.5, type: 'sine' },
            { freq: 1318, start: 0.4, dur: 0.3, vol: 0.5, type: 'sine' },
        ],
        2: [ // نغمة خشبية
            { freq: 600, start: 0, dur: 0.08, vol: 0.7, type: 'triangle' },
            { freq: 800, start: 0.15, dur: 0.08, vol: 0.7, type: 'triangle' },
            { freq: 600, start: 0.3, dur: 0.08, vol: 0.7, type: 'triangle' },
            { freq: 800, start: 0.45, dur: 0.08, vol: 0.7, type: 'triangle' },
        ],
        3: [ // نغمة ساعة
            { freq: 440, start: 0, dur: 0.1, vol: 0.5, type: 'square' },
            { freq: 440, start: 0.2, dur: 0.1, vol: 0.5, type: 'square' },
            { freq: 550, start: 0.4, dur: 0.1, vol: 0.5, type: 'square' },
            { freq: 660, start: 0.6, dur: 0.25, vol: 0.5, type: 'square' },
        ],
        4: [ // نغمة ناعمة
            { freq: 523, start: 0, dur: 0.4, vol: 0.4, type: 'sine' },
            { freq: 659, start: 0.35, dur: 0.4, vol: 0.4, type: 'sine' },
            { freq: 784, start: 0.7, dur: 0.5, vol: 0.4, type: 'sine' },
        ],
    };

    const notes = patterns[tone] || patterns[1];
    notes.forEach(({ freq, start, dur, vol, type }) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + start);
        gain.gain.setValueAtTime(0, now + start);
        gain.gain.linearRampToValueAtTime(vol, now + start + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
        osc.start(now + start);
        osc.stop(now + start + dur + 0.05);
    });
}

// تشغيل النغمة عند انتهاء الجلسة
window.playSessionRing = () => {
    const tone = parseInt(localStorage.getItem('ring-tone') || '1');
    playRingTone(tone);
};

new App();
