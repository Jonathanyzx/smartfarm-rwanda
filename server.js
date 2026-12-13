const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const express = require('express');
const { promisify } = require('util');

const app = express();
const PORT = process.env.PORT || 3000;
const dataDirectory = process.env.SMARTFARM_DATA_DIR || path.join(__dirname, 'data');
const storageQueues = new Map();
const scrypt = promisify(crypto.scrypt);
const configuredSessionSecret = process.env.SMARTFARM_SESSION_SECRET;
if (process.env.NODE_ENV === 'production'
    && (!configuredSessionSecret || Buffer.byteLength(configuredSessionSecret) < 32)) {
    throw new Error('SMARTFARM_SESSION_SECRET must be set to at least 32 bytes in production.');
}
const sessionSecret = configuredSessionSecret || crypto.randomBytes(32).toString('hex');
const sessionLifetimeSeconds = 7 * 24 * 60 * 60;
const sessionCookieName = 'smartfarm_session';
const protectedPages = new Set([
    '/',
    '/index.html',
    '/crops.html',
    '/activities.html',
    '/about.html'
]);
const allowedActivities = new Set([
    'Watering',
    'Fertilizing',
    'Weeding',
    'Harvesting'
]);

app.use(express.json());

function getUsersPath() {
    return path.join(dataDirectory, 'users.json');
}

async function readUsers() {
    const filePath = getUsersPath();
    try {
        const contents = await fs.readFile(filePath, 'utf8');
        const users = JSON.parse(contents);
        if (!Array.isArray(users)) {
            throw new Error(`Stored users in ${filePath} must be a JSON array.`);
        }
        return users;
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        await fs.mkdir(dataDirectory, { recursive: true });
        try {
            await fs.writeFile(filePath, '[]\n', { flag: 'wx' });
        } catch (writeError) {
            if (writeError.code !== 'EEXIST') throw writeError;
        }
        return [];
    }
}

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
    await fs.mkdir(path.dirname(filePath), { recursive: true });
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

function getCookieValue(req, name) {
    const cookies = req.headers.cookie || '';
    const cookie = cookies.split(';').map((part) => part.trim())
        .find((part) => part.startsWith(`${name}=`));
    if (!cookie) return '';
    try {
        return decodeURIComponent(cookie.slice(name.length + 1));
    } catch {
        return '';
    }
}

function signSession(payload) {
    return crypto.createHmac('sha256', sessionSecret).update(payload).digest('base64url');
}

function createSessionCookie(res, req, userId) {
    const expiresAt = Math.floor(Date.now() / 1000) + sessionLifetimeSeconds;
    const payload = `${userId}.${expiresAt}`;
    const value = `${payload}.${signSession(payload)}`;
    const secure = req.secure || req.get('x-forwarded-proto') === 'https';
    res.setHeader('Set-Cookie', [
        `${sessionCookieName}=${encodeURIComponent(value)}`,
        'Path=/',
        `Max-Age=${sessionLifetimeSeconds}`,
        'HttpOnly',
        'SameSite=Lax',
        ...(secure ? ['Secure'] : [])
    ].join('; '));
}

function clearSessionCookie(res, req) {
    const secure = req.secure || req.get('x-forwarded-proto') === 'https';
    res.setHeader('Set-Cookie', [
        `${sessionCookieName}=`,
        'Path=/',
        'Max-Age=0',
        'HttpOnly',
        'SameSite=Lax',
        ...(secure ? ['Secure'] : [])
    ].join('; '));
}

async function getAuthenticatedUser(req) {
    const token = getCookieValue(req, sessionCookieName);
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [userId, expiry, signature] = parts;
    const payload = `${userId}.${expiry}`;
    const expectedSignature = signSession(payload);
    const provided = Buffer.from(signature);
    const expected = Buffer.from(expectedSignature);
    if (provided.length !== expected.length
        || !crypto.timingSafeEqual(provided, expected)
        || !/^\d+$/.test(expiry)
        || Number(expiry) <= Math.floor(Date.now() / 1000)) {
        return null;
    }

    const users = await readUsers();
    return users.find((user) => user.id === userId) || null;
}

function publicUser(user) {
    return { id: user.id, name: user.name, email: user.email };
}

function getAccountRecordsPath(user, recordType) {
    return path.join(dataDirectory, 'accounts', user.id, `${recordType}.json`);
}

async function readAccountRecords(user, recordType) {
    const filePath = getAccountRecordsPath(user, recordType);
    try {
        return await readRecords(filePath);
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;

        const initialRecords = user.legacyDataOwner
            ? await readRecords(path.join(dataDirectory, `${recordType}.json`))
            : [];
        await writeRecords(filePath, initialRecords);
        return initialRecords;
    }
}

async function requireAuthentication(req, res, next) {
    try {
        const user = await getAuthenticatedUser(req);
        if (!user) return res.status(401).json({ error: 'Please log in to continue.' });
        req.user = user;
        return next();
    } catch (error) {
        return next(error);
    }
}

app.post('/api/auth/signup', async (req, res, next) => {
    try {
        const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
            ? req.body
            : {};
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const password = typeof body.password === 'string' ? body.password : '';

        if (!name || name.length > 80) {
            return sendValidationError(res, 'Name is required and must be 80 characters or fewer.');
        }
        if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return sendValidationError(res, 'Enter a valid email address.');
        }
        if (password.length < 10 || Buffer.byteLength(password, 'utf8') > 128) {
            return sendValidationError(res, 'Password must be at least 10 characters and no more than 128 bytes.');
        }

        const salt = crypto.randomBytes(16).toString('hex');
        const passwordHash = await scrypt(password, salt, 64);
        const user = {
            id: crypto.randomUUID(),
            name,
            email,
            passwordSalt: salt,
            passwordHash: passwordHash.toString('hex'),
            legacyDataOwner: false
        };
        const filePath = getUsersPath();

        await withStorageQueue(filePath, async () => {
            const users = await readUsers();
            if (users.some((existingUser) => existingUser.email === email)) {
                const error = new Error('An account with this email already exists.');
                error.status = 409;
                throw error;
            }
            user.legacyDataOwner = users.length === 0;
            users.push(user);
            await writeRecords(filePath, users);
        });

        createSessionCookie(res, req, user.id);
        res.status(201).json({ user: publicUser(user) });
    } catch (error) {
        if (error.status === 409) return res.status(409).json({ error: error.message });
        return next(error);
    }
});

app.post('/api/auth/login', async (req, res, next) => {
    try {
        const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
            ? req.body
            : {};
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const password = typeof body.password === 'string' ? body.password : '';
        const users = await readUsers();
        const user = users.find((candidate) => candidate.email === email);

        if (!user || Buffer.byteLength(password, 'utf8') > 128) {
            return res.status(401).json({ error: 'Email or password is incorrect.' });
        }
        const passwordHash = await scrypt(password, user.passwordSalt, 64);
        const storedHash = Buffer.from(user.passwordHash, 'hex');
        if (storedHash.length !== passwordHash.length
            || !crypto.timingSafeEqual(storedHash, passwordHash)) {
            return res.status(401).json({ error: 'Email or password is incorrect.' });
        }

        createSessionCookie(res, req, user.id);
        return res.json({ user: publicUser(user) });
    } catch (error) {
        return next(error);
    }
});

app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(res, req);
    res.status(204).end();
});

app.get('/api/auth/me', requireAuthentication, (req, res) => {
    res.json({ user: publicUser(req.user) });
});

app.use(async (req, res, next) => {
    if (req.path === '/login.html' || req.path === '/signup.html') {
        try {
            if (await getAuthenticatedUser(req)) return res.redirect('/');
        } catch (error) {
            return next(error);
        }
    }

    if (!protectedPages.has(req.path)) return next();
    try {
        const user = await getAuthenticatedUser(req);
        if (!user) return res.redirect('/login.html');
        req.user = user;
        return next();
    } catch (error) {
        return next(error);
    }
});

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api', (req, res) => {
    res.json({
        message: 'Welcome to SmartFarm Rwanda API!',
        status: 'Application is running successfully'
    });
});

app.get('/api/crops', requireAuthentication, async (req, res) => {
    const filePath = getAccountRecordsPath(req.user, 'crops');
    const crops = await withStorageQueue(filePath, () => readAccountRecords(req.user, 'crops'));
    res.json(crops);
});

app.post('/api/crops', requireAuthentication, async (req, res) => {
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
    const filePath = getAccountRecordsPath(req.user, 'crops');

    await withStorageQueue(filePath, async () => {
        const crops = await readAccountRecords(req.user, 'crops');
        crops.push(crop);
        await writeRecords(filePath, crops);
    });

    res.status(201).json(crop);
});

app.delete('/api/crops/:id', requireAuthentication, async (req, res) => {
    const filePath = getAccountRecordsPath(req.user, 'crops');
    const wasDeleted = await withStorageQueue(filePath, async () => {
        const crops = await readAccountRecords(req.user, 'crops');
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

app.get('/api/activities', requireAuthentication, async (req, res) => {
    const filePath = getAccountRecordsPath(req.user, 'activities');
    const activities = await withStorageQueue(filePath, () => readAccountRecords(req.user, 'activities'));
    res.json(activities);
});

app.post('/api/activities', requireAuthentication, async (req, res) => {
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
    const filePath = getAccountRecordsPath(req.user, 'activities');

    await withStorageQueue(filePath, async () => {
        const activities = await readAccountRecords(req.user, 'activities');
        activities.push(activity);
        await writeRecords(filePath, activities);
    });

    res.status(201).json(activity);
});

app.delete('/api/activities/:id', requireAuthentication, async (req, res) => {
    const filePath = getAccountRecordsPath(req.user, 'activities');
    const wasDeleted = await withStorageQueue(filePath, async () => {
        const activities = await readAccountRecords(req.user, 'activities');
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
