
const cropsApiUrl = '/api/crops';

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

function createRecordItem(name, meta, onDelete) {
    const item = document.createElement('li');
    item.className = 'record-item';

    const avatar = document.createElement('span');
    avatar.className = 'record-avatar';
    avatar.textContent = name.slice(0, 1).toUpperCase();

    const details = document.createElement('div');
    const title = document.createElement('span');
    title.className = 'record-name';
    title.textContent = name;
    const subtitle = document.createElement('span');
    subtitle.className = 'record-meta';
    subtitle.textContent = meta;
    details.append(title, subtitle);

    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'delete-button';
    deleteButton.textContent = '×';
    deleteButton.setAttribute('aria-label', `Delete ${name}`);
    deleteButton.addEventListener('click', onDelete);

    item.append(avatar, details, deleteButton);
    return item;
}

async function fetchJson(url) {
    const response = await fetch(url);
    if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'Unable to load the requested data.');
    }
    return response.json();
}

const cropForm = document.getElementById('cropForm');
const cropList = document.getElementById('cropList');

async function loadCrops() {
    if (!cropList) return;
    try {
        const crops = await fetchJson(cropsApiUrl);
        cropList.replaceChildren();
        if (crops.length === 0) {
            const empty = document.createElement('li');
            empty.className = 'empty-state';
            empty.textContent = 'No crops registered yet.';
            cropList.appendChild(empty);
            return;
        }
        crops.slice().reverse().forEach((crop) => {
            cropList.appendChild(createRecordItem(
                crop.name,
                `Planted ${crop.plantingDate}`,
                async () => {
                    try {
                        const response = await fetch(`${cropsApiUrl}/${encodeURIComponent(crop.id)}`, { method: 'DELETE' });
                        if (!response.ok) throw new Error('Unable to delete this crop.');
                        showToast(`${crop.name} removed`);
                        await loadCrops();
                    } catch (error) {
                        showToast(error.message, true);
                    }
                }
            ));
        });
    } catch (error) {
        cropList.textContent = error.message;
    }
}

if (cropForm) {
    cropForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const name = document.getElementById('cropName').value.trim();
        const plantingDate = document.getElementById('plantingDate').value;
        if (!name || !plantingDate) {
            showToast('Enter a crop name and planting date.', true);
            return;
        }
        try {
            const response = await fetch(cropsApiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, plantingDate })
            });
            if (!response.ok) {
                const result = await response.json();
                throw new Error(result.error || 'Unable to save this crop.');
            }
            cropForm.reset();
            showToast(`${name} registered`);
            await loadCrops();
        } catch (error) {
            showToast(error.message, true);
        }
    });
    loadCrops();
}

const recentCrops = document.getElementById('recentCrops');
if (recentCrops) {
    Promise.all([fetchJson(cropsApiUrl), fetchJson('/api/activities')])
        .then(([crops, activities]) => {
            document.getElementById('cropCount').textContent = crops.length;
            document.getElementById('activityCount').textContent = activities.length;
            document.getElementById('latestActivity').textContent =
                activities.length ? activities[activities.length - 1].activityName : 'None';

            recentCrops.replaceChildren();
            if (crops.length === 0) {
                const empty = document.createElement('li');
                empty.className = 'empty-state';
                empty.textContent = 'No crops registered yet.';
                recentCrops.appendChild(empty);
                return;
            }
            crops.slice().reverse().slice(0, 5).forEach((crop) => {
                recentCrops.appendChild(createRecordItem(
                    crop.name,
                    `Planted ${crop.plantingDate}`,
                    () => {
                        window.location.href = 'crops.html';
                    }
                ));
            });
        })
        .catch(() => {
            recentCrops.textContent = 'Unable to load farm records.';
        });
}
