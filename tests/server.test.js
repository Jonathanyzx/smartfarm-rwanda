const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { after, before, beforeEach, test } = require('node:test');

let app;
let server;
let baseUrl;
let dataDirectory;
const originalDataDirectory = process.env.SMARTFARM_DATA_DIR;

before(async () => {
    dataDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'smartfarm-rwanda-tests-'));
    await Promise.all([
        fs.writeFile(path.join(dataDirectory, 'crops.json'), '[]\n'),
        fs.writeFile(path.join(dataDirectory, 'activities.json'), '[]\n')
    ]);

    process.env.SMARTFARM_DATA_DIR = dataDirectory;
    app = require('../server');
    server = http.createServer(app);

    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });

    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
    await Promise.all([
        fs.writeFile(path.join(dataDirectory, 'crops.json'), '[]\n'),
        fs.writeFile(path.join(dataDirectory, 'activities.json'), '[]\n')
    ]);
});

after(async () => {
    if (server) {
        await new Promise((resolve, reject) => {
            server.close((error) => error ? reject(error) : resolve());
        });
    }

    if (dataDirectory) {
        await fs.rm(dataDirectory, { recursive: true, force: true });
    }

    if (originalDataDirectory === undefined) {
        delete process.env.SMARTFARM_DATA_DIR;
    } else {
        process.env.SMARTFARM_DATA_DIR = originalDataDirectory;
    }
});

async function postJson(resource, body) {
    return fetch(`${baseUrl}${resource}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
}

test('GET endpoints return empty arrays when there are no records', async () => {
    const [cropsResponse, activitiesResponse] = await Promise.all([
        fetch(`${baseUrl}/api/crops`),
        fetch(`${baseUrl}/api/activities`)
    ]);

    assert.equal(cropsResponse.status, 200);
    assert.deepEqual(await cropsResponse.json(), []);
    assert.equal(activitiesResponse.status, 200);
    assert.deepEqual(await activitiesResponse.json(), []);
});

test('POST endpoints reject invalid names, activities, and dates', async () => {
    const invalidCrop = await postJson('/api/crops', {
        name: '',
        plantingDate: '2026-03-15'
    });
    assert.equal(invalidCrop.status, 400);

    const invalidCropDate = await postJson('/api/crops', {
        name: 'Beans',
        plantingDate: '2026-02-30'
    });
    assert.equal(invalidCropDate.status, 400);

    const invalidActivity = await postJson('/api/activities', {
        activityName: 'Pruning',
        activityDate: '2026-03-15'
    });
    assert.equal(invalidActivity.status, 400);

    const invalidActivityDate = await postJson('/api/activities', {
        activityName: 'Watering',
        activityDate: 'not-a-date'
    });
    assert.equal(invalidActivityDate.status, 400);
});

test('POST endpoints assign IDs, return records, and persist them to JSON files', async () => {
    const cropResponse = await postJson('/api/crops', {
        name: 'Beans',
        plantingDate: '2026-03-15'
    });
    assert.equal(cropResponse.status, 201);
    const crop = await cropResponse.json();
    assert.match(crop.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    assert.equal(crop.name, 'Beans');

    const activityResponse = await postJson('/api/activities', {
        activityName: 'Watering',
        activityDate: '2026-03-16'
    });
    assert.equal(activityResponse.status, 201);
    const activity = await activityResponse.json();
    assert.match(activity.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    assert.equal(activity.activityName, 'Watering');

    assert.deepEqual(
        JSON.parse(await fs.readFile(path.join(dataDirectory, 'crops.json'), 'utf8')),
        [crop]
    );
    assert.deepEqual(
        JSON.parse(await fs.readFile(path.join(dataDirectory, 'activities.json'), 'utf8')),
        [activity]
    );
});

test('DELETE endpoints remove records and return 404 for unknown IDs', async () => {
    const cropResponse = await postJson('/api/crops', {
        name: 'Peas',
        plantingDate: '2026-03-17'
    });
    const crop = await cropResponse.json();
    const activityResponse = await postJson('/api/activities', {
        activityName: 'Weeding',
        activityDate: '2026-03-18'
    });
    const activity = await activityResponse.json();

    const cropDelete = await fetch(`${baseUrl}/api/crops/${crop.id}`, { method: 'DELETE' });
    const activityDelete = await fetch(
        `${baseUrl}/api/activities/${activity.id}`,
        { method: 'DELETE' }
    );
    assert.equal(cropDelete.status, 204);
    assert.equal(activityDelete.status, 204);

    const [cropsResponse, activitiesResponse] = await Promise.all([
        fetch(`${baseUrl}/api/crops`),
        fetch(`${baseUrl}/api/activities`)
    ]);
    assert.deepEqual(await cropsResponse.json(), []);
    assert.deepEqual(await activitiesResponse.json(), []);

    const missingCrop = await fetch(`${baseUrl}/api/crops/${crop.id}`, { method: 'DELETE' });
    const missingActivity = await fetch(
        `${baseUrl}/api/activities/${activity.id}`,
        { method: 'DELETE' }
    );
    assert.equal(missingCrop.status, 404);
    assert.equal(missingActivity.status, 404);
});
