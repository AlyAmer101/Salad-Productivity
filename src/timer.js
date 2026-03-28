import { UI } from './ui.js';
import { db } from './db.js';

export class Timer {
    constructor() {
        this.timeLeft = 1500; // 25 mins default
        this.totalTime = 1500;
        this.timerId = null;
        this.isRunning = false;
        this.expectedEndTime = null;
        this.activeActivityId = null;

        this.elements = {
            time: document.querySelector('.timer-time'),
            progress: document.querySelector('.timer-progress'),
            startBtn: document.getElementById('timer-start'),
            activityLabel: document.querySelector('.timer-label')
        };

        this.circumference = 2 * Math.PI * 130;
        if (this.elements.progress) {
            this.elements.progress.style.strokeDasharray = `${this.circumference} ${this.circumference}`;
        }
        this.updateDisplay();
    }

    setActivity(activity) {
        this.activeActivityId = activity.id;
        if (this.elements.activityLabel) {
            this.elements.activityLabel.textContent = activity.title;
        }
    }

    toggle() {
        if (this.isRunning) {
            this.pause();
        } else {
            this.start();
        }
    }

    start() {
        if (!this.activeActivityId) {
            alert('Please select an activity first! Go to Activities & Projects.');
            return;
        }

        this.isRunning = true;
        this.elements.startBtn.textContent = 'Pause';
        clearInterval(this.timerId);

        this.expectedEndTime = Date.now() + (this.timeLeft * 1000);

        this.timerId = setInterval(() => {
            const now = Date.now();
            this.timeLeft = Math.max(0, Math.round((this.expectedEndTime - now) / 1000));
            this.updateDisplay();

            if (this.timeLeft <= 0) {
                this.timeLeft = 0;
                this.complete();
            }
        }, 1000);
    }

    pause() {
        this.isRunning = false;
        this.elements.startBtn.textContent = 'Resume';
        clearInterval(this.timerId);

        if (this.expectedEndTime) {
            const now = Date.now();
            this.timeLeft = Math.max(0, Math.round((this.expectedEndTime - now) / 1000));
            this.expectedEndTime = null;
        }
        this.updateDisplay();
    }

    async complete() {
        this.pause();
        const duration = Math.round(this.totalTime / 60);

        await db.addSession({
            activityId: this.activeActivityId,
            duration: duration,
            date: new Date().toISOString()
        });

        try { window.playSessionRing && window.playSessionRing(); } catch (e) { }
        alert(`Session Complete! You spent ${duration} minutes on ${this.elements.activityLabel.textContent}.`);
        this.reset();

        // Refresh views if needed
        window.dispatchEvent(new CustomEvent('session-complete'));
    }

    playBeep() {
        try {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.type = 'sine';
            osc.frequency.value = 880;
            gain.gain.setValueAtTime(0.1, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 1);
            osc.start();
            osc.stop(ctx.currentTime + 1);
        } catch (e) {
            console.error('Audio beep failed', e);
        }
    }

    reset() {
        this.pause();
        this.timeLeft = this.totalTime;
        this.elements.startBtn.textContent = 'Start Focus';
        this.updateDisplay();
    }

    updateDisplay() {
        this.elements.time.textContent = UI.formatTime(this.timeLeft);
        const offset = this.circumference - (this.timeLeft / this.totalTime) * this.circumference;
        this.elements.progress.style.strokeDashoffset = offset;
    }
}
