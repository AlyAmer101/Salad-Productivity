export const UI = {
    showModal(modalId) {
        const overlay = document.getElementById('modal-container');
        overlay.classList.remove('hidden');
        setTimeout(() => overlay.classList.add('active'), 10);

        const modals = overlay.querySelectorAll('.modal');
        modals.forEach(m => m.classList.add('hidden'));
        document.getElementById(modalId).classList.remove('hidden');
    },

    hideModal() {
        const overlay = document.getElementById('modal-container');
        overlay.classList.remove('active');
        setTimeout(() => overlay.classList.add('hidden'), 300);
    },

    renderActivities(activities, containerId, onSelect) {
        const container = document.getElementById(containerId);
        container.innerHTML = activities.map(activity => `
            <div class="activity-item" data-id="${activity.id}" style="cursor: pointer;">
                <div style="display: flex; align-items: center; gap: 15px;">
                    <span style="font-size: 1.5rem;">${activity.icon || '🥗'}</span>
                    <div>
                        <div style="font-weight: bold;">${activity.title}</div>
                        <div style="font-size: 0.8rem; color: var(--text-muted);">${activity.type}</div>
                    </div>
                </div>
                <div class="activity-time">${Math.round(activity.totalTimeSpent || 0)}m</div>
            </div>
        `).join('');

        container.querySelectorAll('.activity-item').forEach(item => {
            item.onclick = () => onSelect(item.dataset.id);
        });
    },

    formatTime(seconds) {
        const m = Math.floor(seconds / 60);
        const s = seconds % 60;
        return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
};
