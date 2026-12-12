const { validateWorker, registerWorker } = require('./worker_registration');
module.exports = { validateHairdresser: validateWorker, registerHairDresser: registerWorker };
