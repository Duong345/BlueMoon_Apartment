const bcrypt = require('bcrypt');
const { ResidentCollection, ResidentProfileCollection, UserCollection } = require('./config');

const legacyResidentId = '10';
const profileFields = {
    name: 'fullName', dateOfBirth: 'birthdate', phone: 'phone', email: 'email', idNumber: 'idNumber'
};
const dateFormatter = new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC'
});

async function authenticateResident(username, password) {
    if (typeof username !== 'string' || typeof password !== 'string') return null;

    const user = await UserCollection.findOne({ username: username.trim().toLowerCase(), role: 'cudan' });
    if (!user || !(await bcrypt.compare(password, user.password))) return null;
    return user;
}

async function startResidentSession(req, user) {
    await new Promise((resolve, reject) => {
        req.session.regenerate(error => error ? reject(error) : resolve());
    });
    req.session.userId = user.id;
    req.session.name = user.name;
    req.session.role = user.role;
}

async function ensureCuDan(req, res, next) {
    if (req.session.role !== 'cudan') {
        return res.status(403).send('Access Denied: Resident privileges required');
    }

    if (req.session.userId === legacyResidentId) {
        req.residentApartment = 'A0101';
        return next();
    }

    let resident;
    try {
        resident = await ResidentCollection.findOne({ user: req.session.userId, isActive: true })
            .populate('apartment', 'number');
    } catch (error) {
        console.error('Error loading resident account:', error);
        const message = 'Không thể tải hồ sơ cư dân.';
        return req.path.startsWith('/api/')
            ? res.status(500).json({ success: false, error: message })
            : res.status(500).send(message);
    }

    if (!resident?.apartment) {
        const error = 'Tài khoản chưa được liên kết với hồ sơ cư dân và căn hộ.';
        return req.path.startsWith('/api/')
            ? res.status(404).json({ success: false, error })
            : res.status(404).send(error);
    }

    req.resident = resident;
    req.residentApartment = resident.apartment.number;
    req.session.name = resident.fullName;
    res.locals.user.name = resident.fullName;
    return next();
}

function formatResidentProfile(resident) {
    return {
        name: resident.fullName,
        apartment: resident.apartment.number,
        dateOfBirth: resident.birthdate ? dateFormatter.format(resident.birthdate) : '',
        phone: resident.phone || '',
        email: resident.email || '',
        idNumber: resident.idNumber || '',
        moveInDate: resident.moveInDate ? dateFormatter.format(resident.moveInDate) : '',
        updatedAt: resident.updatedAt
    };
}

async function getResidentProfile(req) {
    if (req.resident) return formatResidentProfile(req.resident);

    const profile = await ResidentProfileCollection.findOne({ userId: req.session.userId });
    return profile || new ResidentProfileCollection({
        userId: req.session.userId,
        name: req.session.name,
        apartment: req.residentApartment,
        dateOfBirth: '01/01/1990',
        phone: '0909123456',
        email: 'cudan@example.com',
        idNumber: '001234567890',
        moveInDate: '01/01/2023'
    });
}

function parseBirthdate(value) {
    if (!value) return undefined;

    const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
    const isoDate = parts ? [parts[3], parts[2].padStart(2, '0'), parts[1].padStart(2, '0')].join('-') : value;
    const date = new Date(isoDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate) || Number.isNaN(date.getTime())
        || date.toISOString().slice(0, 10) !== isoDate) {
        throw Object.assign(new Error('Ngày sinh không hợp lệ.'), { status: 400 });
    }
    return date;
}

async function updateResidentProfile(req) {
    const resident = req.resident;
    const profile = resident || await getResidentProfile(req);

    for (const [field, property] of Object.entries(profileFields)) {
        const input = req.body[field];
        if (input === undefined) continue;
        if (typeof input !== 'string' || (field === 'name' && !input.trim())) {
            throw Object.assign(new Error('Thông tin cá nhân không hợp lệ.'), { status: 400 });
        }

        const value = input.trim();
        if (!resident) profile[field] = value;
        else profile[property] = field === 'dateOfBirth' ? parseBirthdate(value) : value;
    }

    profile.updatedAt = new Date();
    await profile.save();
    const result = resident ? formatResidentProfile(profile) : profile.toObject();
    req.session.name = result.name;
    return result;
}

module.exports = { authenticateResident, startResidentSession, ensureCuDan, getResidentProfile, updateResidentProfile };
