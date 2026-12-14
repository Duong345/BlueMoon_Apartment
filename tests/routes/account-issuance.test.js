const mongoose = require('mongoose');
const request = require('supertest');
const bcrypt = require('bcrypt');
const models = require('../../src/config');
let app;

beforeAll(async () => {
    await mongoose.connect(global.testConfig.mongoServer.getUri());
    jest.spyOn(models, 'connectDatabase').mockReturnValue(new Promise(() => {}));
    app = require('../../src/index');
    await models.UserCollection.init();
});

afterAll(async () => {
    jest.restoreAllMocks();
    await mongoose.disconnect();
});

async function login(username, password) {
    const agent = request.agent(app);
    await agent.post('/login').type('form').send({ username, password }).expect(302);
    return agent;
}

test('only the team leader can issue accounts', async () => {
    await request(app).get('/toquan/tai-khoan').expect(302);
    for (const username of ['topho', 'ketoan', 'cudan1']) {
        const agent = await login(username, '123456789');
        await agent.get('/toquan/tai-khoan').expect(403);
        await agent.post('/toquan/tai-khoan').type('form').send({ role: 'topho', username: 'baduser', password: 'password123', name: 'Test' }).expect(403);
    }
    expect(await models.UserCollection.countDocuments({ username: 'baduser' })).toBe(0);
});

async function csrf(agent) {
    const page = await agent.get('/toquan/tai-khoan').expect(200);
    return page.text.match(/name="csrfToken" value="([^"]+)"/)[1];
}

test('issue staff accounts with their existing roles and hashed passwords', async () => {
    const leader = await login('totruong', '123456789');
    const csrfToken = await csrf(leader);
    await leader.post('/toquan/tai-khoan').type('form').send({}).expect(403);
    for (const [role, username, destination] of [['topho', 'new.deputy', '/topho/dashboard'], ['ketoan', 'new.accountant', '/admin/dashboard']]) {
        await leader.post('/toquan/tai-khoan').type('form').send({ role, username, password: 'password123', name: 'Người dùng', csrfToken }).expect(302);
        const user = await models.UserCollection.findOne({ username });
        expect(user.password).not.toBe('password123');
        expect(await bcrypt.compare('password123', user.password)).toBe(true);
        const agent = request.agent(app);
        await agent.post('/login').type('form').send({ username, password: 'password123' }).expect(302).expect('Location', destination);
        await agent.get('/toquan/tai-khoan').expect(403);
    }
});

test('resident account requires an existing household member and apartment and cannot be duplicated', async () => {
    const leader = await login('totruong', '123456789');
    const household = await models.HoKhauCollection.create({ soHoKhau: 'ACCOUNT-HK', hoTenChuHo: 'Nguyễn An', diaChi: 'A101' });
    const person = await models.NhanKhauCollection.create({ hoTen: 'Nguyễn An', ngaySinh: new Date('1990-01-01'), gioiTinh: 'Nam', hoKhau: household._id });
    const apartment = await models.ApartmentCollection.create({ number: 'A101', floor: 1, block: 'A', type: '2BHK', area: 70 });
    const csrfToken = await csrf(leader);
    const body = { role: 'cudan', username: 'resident.new', password: 'password123', nhanKhauId: String(person._id), apartmentId: String(apartment._id), csrfToken };
    await leader.post('/toquan/tai-khoan').type('form').send(body).expect(302);
    const user = await models.UserCollection.findOne({ username: body.username });
    expect(String(user.nhanKhau)).toBe(String(person._id));
    const resident = await models.ResidentCollection.findOne({ user: user._id });
    expect(String(resident.apartment)).toBe(String(apartment._id));
    const agent = await login(body.username, body.password);
    await agent.get('/cudan/thong-tin').expect(200).expect(/Nguyễn An/);
    await leader.post('/toquan/tai-khoan').type('form').send({ ...body, username: 'resident.duplicate' }).expect(400);
    await leader.post('/toquan/tai-khoan').type('form').send({ ...body, username: 'resident.invalid', nhanKhauId: 'invalid' }).expect(400);
    await leader.post('/toquan/tai-khoan').type('form').send({ ...body, username: 'totruong' }).expect(400);
    expect(await models.UserCollection.countDocuments({ username: { $in: ['resident.duplicate', 'resident.invalid'] } })).toBe(0);
});
