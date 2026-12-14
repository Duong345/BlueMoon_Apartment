const mongoose = require('mongoose');
const request = require('supertest');
const bcrypt = require('bcrypt');
const models = require('../../src/config');
let app, leader, token;

beforeAll(async () => {
    await mongoose.connect(global.testConfig.mongoServer.getUri());
    jest.spyOn(models, 'connectDatabase').mockReturnValue(new Promise(() => {}));
    app = require('../../src/index');
});
afterAll(async () => { jest.restoreAllMocks(); await mongoose.disconnect(); });
beforeEach(async () => {
    leader = request.agent(app);
    await leader.post('/login').type('form').send({ username: 'totruong', password: '123456789' });
    const page = await leader.get('/toquan/tai-khoan').expect(200);
    token = page.text.match(/name="csrfToken" value="([^"]+)"/)[1];
});

test('only leader may update or delete and csrf is required', async () => {
    const user = await models.UserCollection.create({ username: 'crud.staff', name: 'Nhân viên', password: await bcrypt.hash('password123', 10), role: 'topho' });
    const deputy = request.agent(app);
    await deputy.post('/login').type('form').send({ username: user.username, password: 'password123' }).expect(302);
    await deputy.post(`/toquan/tai-khoan/${user.id}/edit`).type('form').send({ csrfToken: token }).expect(403);
    await deputy.post(`/toquan/tai-khoan/${user.id}/delete`).type('form').send({ csrfToken: token }).expect(403);
    await leader.post(`/toquan/tai-khoan/${user.id}/delete`).type('form').send({}).expect(403);
});

test('editing role and password revokes old role session and deleting revokes session', async () => {
    const user = await models.UserCollection.create({ username: 'crud.change', name: 'Tổ phó', password: await bcrypt.hash('password123', 10), role: 'topho' });
    const old = request.agent(app);
    await old.post('/login').type('form').send({ username: user.username, password: 'password123' }).expect(302);
    await leader.post(`/toquan/tai-khoan/${user.id}/edit`).type('form').send({ csrfToken: token, name: 'Kế toán', role: 'ketoan', password: 'password456' }).expect(302);
    await old.get('/topho/dashboard').expect(302).expect('Location', '/login');
    const updated = await models.UserCollection.findById(user.id);
    expect(updated.role).toBe('admin');
    expect(await bcrypt.compare('password456', updated.password)).toBe(true);
    const current = request.agent(app);
    await current.post('/login').type('form').send({ username: user.username, password: 'password456' }).expect(302);
    await leader.post(`/toquan/tai-khoan/${user.id}/delete`).type('form').send({ csrfToken: token }).expect(302);
    await current.get('/admin/dashboard').expect(302).expect('Location', '/login');
});

test('resident history prevents deletion; unreferenced resident can be removed', async () => {
    const apartment = await models.ApartmentCollection.create({ number: 'T101', floor: 1, block: 'T', type: '2BHK', area: 75 });
    const user = await models.UserCollection.create({ username: 'crud.resident', name: 'Nguyễn Thanh Tân', password: 'hash', role: 'cudan' });
    const resident = await models.ResidentCollection.create({ user: user._id, apartment: apartment._id, fullName: user.name });
    const feedback = await models.FeedbackCollection.create({ residentId: resident._id, apartmentId: apartment._id, resident: user.name, apartment: apartment.number, title: 'Đèn hỏng', description: 'Đèn hành lang cần sửa.' });
    await leader.post(`/toquan/tai-khoan/${user.id}/delete`).type('form').send({ csrfToken: token }).expect(400);
    expect(await models.UserCollection.findById(user.id)).not.toBeNull();
    await feedback.deleteOne();
    await leader.post(`/toquan/tai-khoan/${user.id}/delete`).type('form').send({ csrfToken: token }).expect(302);
    expect(await models.ResidentCollection.findById(resident.id)).toBeNull();
});
