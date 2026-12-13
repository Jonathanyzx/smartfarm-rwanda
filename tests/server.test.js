const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { after, before, beforeEach, test } = require('node:test');

const originalSessionSecret = process.env.SMARTFARM_SESSION_SECRET;
let app;
let server;
let baseUrl;
let dataDirectory;
let authCookie;
let testUserId;
const originalDataDirectory = process.env.SMARTFARM_DATA_DIR;

before(async () => {
    dataDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'smartfarm-rwanda-tests-'));
    await Promise.all([
        fs.writeFile(path.join(dataDirectory, 'crops.json'), '[]\n'),
        fs.writeFile(path.join(dataDirectory, 'activities.json'), '[]\n'),
        fs.writeFile(path.join(dataDirectory, 'users.json'), '[]\n')
    ]);

    process.env.SMARTFARM_DATA_DIR = dataDirectory;
    process.env.SMARTFARM_SESSION_SECRET = 'test-session-secret-with-at-least-32-bytes';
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
        fs.writeFile(path.join(dataDirectory, 'activities.json'), '[]\n'),
        fs.writeFile(path.join(dataDirectory, 'users.json'), '[]\n'),
        fs.rm(path.join(dataDirectory, 'accounts'), { recursive: true, force: true })
    ]);

    authCookie = null;
    const response = await postJson('/api/auth/signup', {
        name: 'Test Farmer',
        email: 'farmer@example.com',
        password: 'a-secure-test-password'
    }, null);
    assert.equal(response.status, 201);
    authCookie = response.headers.get('set-cookie').split(';', 1)[0];
    testUserId = (await response.json()).user.id;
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
    if (originalSessionSecret === undefined) {
        delete process.env.SMARTFARM_SESSION_SECRET;
    } else {
        process.env.SMARTFARM_SESSION_SECRET = originalSessionSecret;
    }
});

async function apiFetch(resource, options = {}, cookie = authCookie) {
    const headers = { ...(options.headers || {}) };
    if (cookie) headers.Cookie = cookie;
    return fetch(`${baseUrl}${resource}`, { ...options, headers });
}

async function postJson(resource, body, cookie = authCookie) {
    return fetch(`${baseUrl}${resource}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(cookie ? { Cookie: cookie } : {})
        },
        body: JSON.stringify(body)
    });
}

test('GET endpoints return empty arrays when there are no records', async () => {
    const [cropsResponse, activitiesResponse] = await Promise.all([
        apiFetch('/api/crops'),
        apiFetch('/api/activities')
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

test('POST endpoints assign IDs, return records, and persist them per account', async () => {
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
        JSON.parse(await fs.readFile(path.join(dataDirectory, 'accounts', testUserId, 'crops.json'), 'utf8')),
        [crop]
    );
    assert.deepEqual(
        JSON.parse(await fs.readFile(path.join(dataDirectory, 'accounts', testUserId, 'activities.json'), 'utf8')),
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

    const cropDelete = await apiFetch(`/api/crops/${crop.id}`, { method: 'DELETE' });
    const activityDelete = await apiFetch(`/api/activities/${activity.id}`, { method: 'DELETE' });
    assert.equal(cropDelete.status, 204);
    assert.equal(activityDelete.status, 204);

    const [cropsResponse, activitiesResponse] = await Promise.all([
        apiFetch('/api/crops'),
        apiFetch('/api/activities')
    ]);
    assert.deepEqual(await cropsResponse.json(), []);
    assert.deepEqual(await activitiesResponse.json(), []);

    const missingCrop = await apiFetch(`/api/crops/${crop.id}`, { method: 'DELETE' });
    const missingActivity = await apiFetch(`/api/activities/${activity.id}`, { method: 'DELETE' });
    assert.equal(missingCrop.status, 404);
    assert.equal(missingActivity.status, 404);
});

test('farm pages and APIs require an account session', async () => {
    const [pageResponse, cropsResponse] = await Promise.all([
        fetch(`${baseUrl}/`, { redirect: 'manual' }),
        fetch(`${baseUrl}/api/crops`)
    ]);

    assert.equal(pageResponse.status, 302);
    assert.equal(pageResponse.headers.get('location'), '/login.html');
    assert.equal(cropsResponse.status, 401);
});

test('signup rejects invalid input and duplicate email addresses', async () => {
    const shortPassword = await postJson('/api/auth/signup', {
        name: 'Farmer',
        email: 'new@example.com',
        password: 'short'
    }, null);
    assert.equal(shortPassword.status, 400);

    const duplicate = await postJson('/api/auth/signup', {
        name: 'Another Farmer',
        email: 'FARMER@example.com',
        password: 'another-secure-password'
    }, null);
    assert.equal(duplicate.status, 409);
});

test('login authenticates with the stored password and logout clears the session', async () => {
    const invalidLogin = await postJson('/api/auth/login', {
        email: 'farmer@example.com',
        password: 'incorrect-password'
    }, null);
    assert.equal(invalidLogin.status, 401);

    const login = await postJson('/api/auth/login', {
        email: 'FARMER@example.com',
        password: 'a-secure-test-password'
    }, null);
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';', 1)[0];
    assert.equal((await login.json()).user.id, testUserId);
    assert.equal((await apiFetch('/api/auth/me', {}, cookie)).status, 200);

    const logout = await apiFetch('/api/auth/logout', { method: 'POST' }, cookie);
    assert.equal(logout.status, 204);
    const clearedCookie = logout.headers.get('set-cookie').split(';', 1)[0];
    assert.equal((await apiFetch('/api/auth/me', {}, clearedCookie)).status, 401);
});

test('each account sees only its own farm records', async () => {
    const cropResponse = await postJson('/api/crops', {
        name: 'Beans',
        plantingDate: '2026-03-15'
    });
    assert.equal(cropResponse.status, 201);

    const secondSignup = await postJson('/api/auth/signup', {
        name: 'Second Farmer',
        email: 'second@example.com',
        password: 'a-different-secure-password'
    }, null);
    assert.equal(secondSignup.status, 201);
    const secondCookie = secondSignup.headers.get('set-cookie').split(';', 1)[0];

    const secondCrops = await apiFetch('/api/crops', {}, secondCookie);
    assert.deepEqual(await secondCrops.json(), []);
    const firstCrops = await apiFetch('/api/crops');
    assert.equal((await firstCrops.json()).length, 1);
});
