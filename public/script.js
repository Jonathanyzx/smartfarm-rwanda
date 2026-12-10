
const cropForm = document.getElementById('cropForm');
const cropList = document.getElementById('cropList');
const cropsApiUrl = '/api/crops';

function renderCrops(crops) {
    cropList.replaceChildren();

    if (crops.length === 0) {
        const emptyItem = document.createElement('li');
        emptyItem.textContent = 'No crops added yet.';
        cropList.appendChild(emptyItem);
        return;
    }

    crops.forEach((crop) => {
        const listItem = document.createElement('li');
        listItem.append(`${crop.name} - Planted on ${crop.plantingDate} `);

        const deleteButton = document.createElement('button');
        deleteButton.textContent = 'Delete';
        deleteButton.style.marginLeft = '15px';
        deleteButton.style.padding = '5px 10px';
        deleteButton.style.backgroundColor = '#dc3545';
        deleteButton.addEventListener('click', async () => {
            try {
                const response = await fetch(`${cropsApiUrl}/${encodeURIComponent(crop.id)}`, {
                    method: 'DELETE'
                });

                if (!response.ok) {
                    const result = await response.json();
                    throw new Error(result.error || 'Unable to delete this crop.');
                }

                await loadCrops();
            } catch (error) {
                alert(`Unable to delete crop: ${error.message}`);
            }
        });

        listItem.appendChild(deleteButton);
        cropList.appendChild(listItem);
    });
}

async function loadCrops() {
    const response = await fetch(cropsApiUrl);

    if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || 'Unable to load crops.');
    }

    renderCrops(await response.json());
}

cropForm.addEventListener('submit', async function(event) {
    event.preventDefault();

    const cropName = document.getElementById('cropName').value.trim();
    const plantingDate = document.getElementById('plantingDate').value;

    if (!cropName || !plantingDate) {
        alert('Please enter the crop name and planting date.');
        return;
    }

    try {
        const response = await fetch(cropsApiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: cropName, plantingDate })
        });

        if (!response.ok) {
            const result = await response.json();
            throw new Error(result.error || 'Unable to save this crop.');
        }

        cropForm.reset();
        await loadCrops();
    } catch (error) {
        alert(`Unable to save crop: ${error.message}`);
    }
});

loadCrops().catch((error) => {
    cropList.textContent = `Unable to load crops: ${error.message}`;
});
