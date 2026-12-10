const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const express = require('express');

const app = express();
const PORT = process.env.PORT || 3000;
const dataDirectory = process.env.SMARTFARM_DATA_DIR || path.join(__dirname, 'data');
const storageQueues = new Map();
const allowedActivities = new Set([
    'Watering',
    'Fertilizing',
    'Weeding',
    'Harvesting'
]);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function withStorageQueue(filePath, action) {
    const previousAction = storageQueues.get(filePath) || Promise.resolve();
    const currentAction = previousAction.then(action);
    storageQueues.set(filePath, currentAction.catch(() => {}));
    return currentAction;
}

async function readRecords(filePath) {
    const contents = await fs.readFile(filePath, 'utf8');
    const records = JSON.parse(contents);

    if (!Array.isArray(records)) {
        throw new Error(`Stored records in ${filePath} must be a JSON array.`);
    }

    return records;
}

async function writeRecords(filePath, records) {
    const temporaryPath = `${filePath}.tmp`;
    await fs.writeFile(temporaryPath, `${JSON.stringify(records, null, 2)}\n`, 'utf8');
    await fs.rename(temporaryPath, filePath);
}

function isValidDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return false;
    }

    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function sendValidationError(res, message) {
    return res.status(400).json({ error: message });
}

app.get('/api', (req, res) => {
    res.json({
        message: 'Welcome to SmartFarm Rwanda API!',
        status: 'Application is running successfully'
    });
});

app.get('/api/crops', async (req, res) => {
    const filePath = path.join(dataDirectory, 'crops.json');
    const crops = await withStorageQueue(filePath, () => readRecords(filePath));
    res.json(crops);
});

app.post('/api/crops', async (req, res) => {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? req.body
        : {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const plantingDate = body.plantingDate;

    if (!name || name.length > 100) {
        return sendValidationError(res, 'Crop name is required and must be 100 characters or fewer.');
    }

    if (!isValidDate(plantingDate)) {
        return sendValidationError(res, 'Planting date must be a valid date in YYYY-MM-DD format.');
    }

    const crop = { id: crypto.randomUUID(), name, plantingDate };
    const filePath = path.join(dataDirectory, 'crops.json');

    await withStorageQueue(filePath, async () => {
        const crops = await readRecords(filePath);
        crops.push(crop);
        await writeRecords(filePath, crops);
    });

    res.status(201).json(crop);
});

app.delete('/api/crops/:id', async (req, res) => {
    const filePath = path.join(dataDirectory, 'crops.json');
    const wasDeleted = await withStorageQueue(filePath, async () => {
        const crops = await readRecords(filePath);
        const remainingCrops = crops.filter((crop) => crop.id !== req.params.id);

        if (remainingCrops.length === crops.length) {
            return false;
        }

        await writeRecords(filePath, remainingCrops);
        return true;
    });

    if (!wasDeleted) {
        return res.status(404).json({ error: 'Crop not found.' });
    }

    res.status(204).end();
});

app.get('/api/activities', async (req, res) => {
    const filePath = path.join(dataDirectory, 'activities.json');
    const activities = await withStorageQueue(filePath, () => readRecords(filePath));
    res.json(activities);
});

app.post('/api/activities', async (req, res) => {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? req.body
        : {};
    const activityName = typeof body.activityName === 'string'
        ? body.activityName
        : '';
    const activityDate = body.activityDate;

    if (!allowedActivities.has(activityName)) {
        return sendValidationError(res, 'Choose a valid farm activity.');
    }

    if (!isValidDate(activityDate)) {
        return sendValidationError(res, 'Activity date must be a valid date in YYYY-MM-DD format.');
    }

    const activity = {
        id: crypto.randomUUID(),
        activityName,
        activityDate
    };
    const filePath = path.join(dataDirectory, 'activities.json');

    await withStorageQueue(filePath, async () => {
        const activities = await readRecords(filePath);
        activities.push(activity);
        await writeRecords(filePath, activities);
    });

    res.status(201).json(activity);
});

app.delete('/api/activities/:id', async (req, res) => {
    const filePath = path.join(dataDirectory, 'activities.json');
    const wasDeleted = await withStorageQueue(filePath, async () => {
        const activities = await readRecords(filePath);
        const remainingActivities = activities.filter(
            (activity) => activity.id !== req.params.id
        );

        if (remainingActivities.length === activities.length) {
            return false;
        }

        await writeRecords(filePath, remainingActivities);
        return true;
    });

    if (!wasDeleted) {
        return res.status(404).json({ error: 'Activity not found.' });
    }

    res.status(204).end();
});

app.use((error, req, res, next) => {
    if (res.headersSent) {
        return next(error);
    }

    if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
        return res.status(400).json({ error: 'Request body must be valid JSON.' });
    }

    console.error('Request failed:', error);
    res.status(500).json({ error: 'An internal server error occurred.' });
});

if (require.main === module) {
    app.listen(PORT, '0.0.0.0', () => {
        console.log(`SmartFarm Rwanda is running on port ${PORT}`);
    });
}

module.exports = app;
