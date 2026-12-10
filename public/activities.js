
const activityForm = document.getElementById('activityForm');
const activityList = document.getElementById('activityList');
const activitiesApiUrl = '/api/activities';

function renderActivities(activities) {
    activityList.replaceChildren();

    if (activities.length === 0) {
        const emptyItem = document.createElement('li');
        emptyItem.textContent = 'No activities recorded yet.';
        activityList.appendChild(emptyItem);
        return;
    }

    activities.forEach((activity) => {
        const listItem = document.createElement('li');
        listItem.append(
            `${activity.activityName} - Recorded on ${activity.activityDate} `
        );

        const deleteButton = document.createElement('button');
        deleteButton.textContent = 'Delete';
        deleteButton.style.marginLeft = '15px';
        deleteButton.style.padding = '5px 10px';
        deleteButton.style.backgroundColor = '#dc3545';
        deleteButton.addEventListener('click', async () => {
            try {
                const response = await fetch(
                    `${activitiesApiUrl}/${encodeURIComponent(activity.id)}`,
                    { method: 'DELETE' }
                );

                if (!response.ok) {
                    const result = await response.json();
                    throw new Error(result.error || 'Unable to delete this activity.');
                }

                await loadActivities();
            } catch (error) {
                alert(`Unable to delete activity: ${error.message}`);
            }
        });

        listItem.appendChild(deleteButton);
        activityList.appendChild(listItem);
    });
}

async function loadActivities() {
    const response = await fetch(activitiesApiUrl);

    if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || 'Unable to load activities.');
    }

    renderActivities(await response.json());
}

activityForm.addEventListener('submit', async function(event) {
    event.preventDefault();

    const activityName = document.getElementById('activityName').value;
    const activityDate = document.getElementById('activityDate').value;

    if (!activityName || !activityDate) {
        alert('Please select an activity and enter its date.');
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
            throw new Error(result.error || 'Unable to save this activity.');
        }

        activityForm.reset();
        await loadActivities();
    } catch (error) {
        alert(`Unable to save activity: ${error.message}`);
    }
});

loadActivities().catch((error) => {
    activityList.textContent = `Unable to load activities: ${error.message}`;
});
