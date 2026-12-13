const mongoose = require('mongoose');

describe('database connection', () => {
  const originalUri = process.env.MONGODB_URI;
  let models;

  beforeAll(() => {
    models = require('../src/config');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = originalUri;
  });

  test('uses loopback by default and seeds after connecting', async () => {
    delete process.env.MONGODB_URI;
    const connect = jest.spyOn(mongoose, 'connect').mockResolvedValue();
    jest.spyOn(models.UserCollection, 'findOne').mockResolvedValue({});
    jest.spyOn(models.UserCollection, 'countDocuments').mockResolvedValue(1);
    // Skip sample creation without making database requests.
    jest.spyOn(models.ApartmentCollection, 'countDocuments').mockRejectedValue(new Error('skip sample data'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await models.connectDatabase();
    expect(connect).toHaveBeenCalledWith('mongodb://127.0.0.1:27017/BlueMoonApartment');
    expect(models.UserCollection.findOne).toHaveBeenCalled();
  });

  test('uses configured URI and propagates connection failure without seeding', async () => {
    process.env.MONGODB_URI = 'mongodb://example.test/custom';
    const error = new Error('connection failed');
    const connect = jest.spyOn(mongoose, 'connect').mockRejectedValue(error);
    const findOne = jest.spyOn(models.UserCollection, 'findOne');
    await expect(models.connectDatabase()).rejects.toBe(error);
    expect(connect).toHaveBeenCalledWith(process.env.MONGODB_URI);
    expect(findOne).not.toHaveBeenCalled();
  });
});

describe('server startup', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.resetModules();
    process.exitCode = 0;
  });

  test.each([true, false])('only listens when connection succeeds: %s', async (success) => {
    let settle;
    const connection = new Promise((resolve, reject) => { settle = success ? resolve : reject; });
    jest.doMock('../src/config', () => ({ connectDatabase: () => connection }));
    const listen = jest.spyOn(require('express').application, 'listen').mockImplementation(() => {});
    const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
    require('../src/index');
    expect(listen).not.toHaveBeenCalled();
    settle(success ? undefined : new Error('unavailable'));
    await new Promise(resolve => setImmediate(resolve));
    expect(listen).toHaveBeenCalledTimes(success ? 1 : 0);
    if (!success) {
      expect(process.exitCode).toBe(1);
      expect(errorLog).toHaveBeenCalledWith('Database cannot be connected:', 'unavailable');
    }
    jest.dontMock('../src/config');
  });
});
