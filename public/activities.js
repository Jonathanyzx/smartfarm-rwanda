const activitiesApiUrl = '/api/activities';
const activityForm = document.getElementById('activityForm');
const activityList = document.getElementById('activityList');
const menuButton = document.getElementById('menuButton');
const sidebar = document.getElementById('sidebar');
const today = document.getElementById('today');

if (today) {
    today.textContent = new Intl.DateTimeFormat('en-RW', {
        weekday: 'short',
        day: 'numeric',
        month: 'long',
        year: 'numeric'
    }).format(new Date());
}

if (menuButton && sidebar) {
    menuButton.addEventListener('click', () => {
        const isOpen = sidebar.classList.toggle('open');
        menuButton.setAttribute('aria-expanded', String(isOpen));
    });
}

const logoutButton = document.getElementById('logoutButton');
if (logoutButton) {
    logoutButton.addEventListener('click', async () => {
        try {
            const response = await fetch('/api/auth/logout', { method: 'POST' });
            if (!response.ok) throw new Error('Unable to sign out.');
            window.location.assign('/login.html');
        } catch (error) {
            showToast(error.message, true);
        }
    });
}

function showToast(message, isError = false) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.toggle('error', isError);
    toast.classList.add('visible');
    window.setTimeout(() => toast.classList.remove('visible'), 2600);
}

function createActivityItem(activity, onDelete) {
    const item = document.createElement('li');
    item.className = 'record-item';

    const avatar = document.createElement('span');
    avatar.className = 'record-avatar';
    avatar.textContent = activity.activityName.slice(0, 1);

    const details = document.createElement('div');
    const name = document.createElement('span');
    name.className = 'record-name';
    name.textContent = activity.activityName;
    const meta = document.createElement('span');
    meta.className = 'record-meta';
    meta.textContent = `Recorded ${activity.activityDate}`;
    details.append(name, meta);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'delete-button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Delete ${activity.activityName}`);
    remove.addEventListener('click', onDelete);

    item.append(avatar, details, remove);
    return item;
}

async function loadActivities() {
    if (!activityList) return;
    try {
        const response = await fetch(activitiesApiUrl);
        if (!response.ok) throw new Error('Unable to load activities.');
        const activities = await response.json();
        activityList.replaceChildren();

        if (activities.length === 0) {
            const empty = document.createElement('li');
            empty.className = 'empty-state';
            empty.textContent = 'No activities recorded yet.';
            activityList.appendChild(empty);
            return;
        }

        activities.slice().reverse().forEach((activity) => {
            activityList.appendChild(createActivityItem(activity, async () => {
                try {
                    const deleteResponse = await fetch(
                        `${activitiesApiUrl}/${encodeURIComponent(activity.id)}`,
                        { method: 'DELETE' }
                    );
                    if (!deleteResponse.ok) throw new Error('Unable to delete this activity.');
                    showToast(`${activity.activityName} removed`);
                    await loadActivities();
                } catch (error) {
                    showToast(error.message, true);
                }
            }));
        });
    } catch (error) {
        activityList.textContent = error.message;
    }
}

if (activityForm) {
    activityForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const activityName = document.getElementById('activityName').value;
        const activityDate = document.getElementById('activityDate').value;

        if (!activityName || !activityDate) {
            showToast('Select an activity and enter its date.', true);
            return;
        }

        try {
            const response = await fetch(activitiesApiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ activityName, activityDate })
            });
            if (!response.ok) {
                const result = await response.json();
                throw new Error(result.error || 'Unable to save activity.');
            }
            activityForm.reset();
            showToast(`${activityName} recorded`);
            await loadActivities();
        } catch (error) {
            showToast(error.message, true);
        }
    });

    loadActivities();
}
