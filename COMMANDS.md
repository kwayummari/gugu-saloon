# 📋 Available Commands

## 🗄️ Database Migrations

### Run all pending migrations
```bash
npm run migrate
```

### Check migration status (planned)
```bash
npm run migrate:status
```

---

## 🚀 Server Commands

### Start the server
```bash
node server.js
```

### Start with auto-reload (if nodemon installed)
```bash
nodemon server.js
```

---

## 📦 Package Management

### Install all dependencies
```bash
npm install
```

### Install a new package
```bash
npm install <package-name>
```

### Update packages
```bash
npm update
```

---

## 🔍 Database Commands

### Connect to MySQL
```bash
mysql -u root -p gugu
```

### Check migrations
```sql
SELECT * FROM migrations ORDER BY id;
```

### Check login history
```sql
SELECT * FROM login_history ORDER BY login_time DESC LIMIT 10;
```

### View hairdresser structure
```sql
DESCRIBE hairdresser;
```

---

## 🧪 Testing

### Test SMS service
```bash
node -e "
const { sendSMS } = require('./services/smsService');
sendSMS('0762996305', 'Test SMS 🎉').then(console.log);
"
```

### Test login endpoint
```bash
curl -X POST http://localhost:4000/loginHairDresser \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "name=Noreen gustaving macha&password=YourPassword123!"
```

---

## 📊 Useful Queries

### Count total logins
```sql
SELECT COUNT(*) as total_logins FROM login_history;
```

### Today's logins
```sql
SELECT * FROM login_history 
WHERE DATE(login_time) = CURDATE() 
ORDER BY login_time DESC;
```

### SMS delivery stats
```sql
SELECT 
  sms_sent,
  COUNT(*) as count
FROM login_history
GROUP BY sms_sent;
```

### Most active users
```sql
SELECT 
  user_name,
  COUNT(*) as login_count,
  MAX(login_time) as last_login
FROM login_history
GROUP BY user_name
ORDER BY login_count DESC
LIMIT 10;
```

---

## 🔧 Development

### Check Node version
```bash
node --version
```

### Check npm version
```bash
npm --version
```

### List installed packages
```bash
npm list --depth=0
```

### Check for vulnerabilities
```bash
npm audit
```

### Fix vulnerabilities
```bash
npm audit fix
```

---

## 📝 Logs

### View server logs (if using PM2)
```bash
pm2 logs
```

### View specific log
```bash
tail -f logs/error.log
```

---

## 🎯 Quick Setup (New Environment)

```bash
# 1. Navigate to project
cd /Users/mac/nodejs-projects/gugu/gugu-saloon

# 2. Install dependencies
npm install

# 3. Configure .env
cp .env.example .env
# Then edit .env with your credentials

# 4. Run migrations
npm run migrate

# 5. Start server
node server.js
```

---

## 🆘 Troubleshooting

### Clear node_modules and reinstall
```bash
rm -rf node_modules package-lock.json
npm install
```

### Reset migrations (CAREFUL!)
```sql
-- This will re-run all migrations
TRUNCATE TABLE migrations;
```

### Check database connection
```bash
node -e "
const mysql = require('mysql2');
const conn = mysql.createConnection({
  host: 'localhost',
  user: 'root',
  password: '',
  database: 'gugu'
});
conn.connect(err => {
  if (err) console.error('❌ Error:', err);
  else console.log('✅ Connected!');
  conn.end();
});
"
```

---

**Keep this file handy for quick reference!** 📚


## Multi-service orders and payroll

An order may contain a hairstyle with optional washing and kuchambua, washing
alone, kuchambua alone, or washing and kuchambua together. Each category may
appear once (1–3 services total), and every selected service needs an assigned worker.
Optional extras start unchecked in mobile checkout.
The same worker can perform more than one service and can work day and night.
Service types are `hairdressing`, `washing`, and `kuchambua`; payroll filters by
work performed, not by a permanent employee role.

Rollout order:
1. Back up the production database and run the pending migrations, including
   `012_add_hairdresser_registration_date.sql` and `013_multi_service_orders.sql`.
2. Deploy the API, then the admin frontend and mobile app. Existing one-service
   API clients remain supported. Do not deploy the updated queries before the migration.
3. In admin Services, create or classify washing and kuchambua services and set
   their actual prices and worker pay. Existing services stay under hairdressing;
   no service prices are assumed or seeded by this migration.
4. Register workers using Add Worker. Use each worker's service assignments to
   enable/disable which services they may perform. Eligibility applies to both shifts.

`POST /api/addOrder` accepts customer name/phone, companyId, branchId,
managerId, a six-digit randomNumber (receipt), a stable requestId, and:

```json
{
  "services": [
    { "serviceId": 1, "workerId": 1 },
    { "serviceId": 2, "workerId": 2 },
    { "serviceId": 3, "workerId": 3 }
  ]
}
```

Form clients may JSON-encode the services field. The API takes prices and pay
from service settings, validates branch and enabled assignments, saves all lines
in a transaction, and returns one receipt with services and totalAmount. Retrying
an identical requestId/receipt retrieves the saved receipt without duplicate pay
or SMS. Customer counts and shift order counts count one receipt, while revenue
and worker pay sum all service lines. New price/pay snapshots survive catalog edits.
Legacy orders retain their existing pricing behavior and appear in Hairdressers payroll.

`POST /api/getPayroll` accepts companyId, branchId, date (`YYYY-MM-DD`), and
serviceType (`hairdressing`, `washing`, or `kuchambua`). It includes both shifts.
Responses include workerId, workerName, totalPay, serviceCount, date, serviceType,
plus the old hairdresser field aliases for older clients.

Unit checks: `node --test tests/order-service.test.js`.
Integration checks require a fresh, isolated MySQL 8 container bound only to
127.0.0.1:33317 with database gugu_test and test-only password gugu-test-only.
Set GUGU_RUN_MYSQL_TESTS=1 and run `node --test tests/multi-service.integration.test.js`.
The integration fixture creates tables and applies migrations in that test database;
never point it at production. `tests/preview-api.cjs` is a localhost-only test API
using this same fixture, with SMS disabled, for browser tests.

### Repair the approved 12 December 2026 payroll categories

Live review found company 1, branch 2 has 9 Kuosha Nywele lines (service 98)
and 15 Kuchambua lines (service 159) on business date 2026-12-12 recorded as
hairdressing. Their catalog categories have been corrected separately.
Existing receipt snapshots need the explicit correction below before those
old lines appear in the Washers and Wachambuzi payroll tabs.

Run on the API host with its database environment, after backing up the database:

```sh
node scripts/correct-payroll-categories.js --company 1 --branch 2 --date 2026-12-12 --service 98:washing --service 159:kuchambua
```

The default is a read-only dry run. Review the row count and worker pay amounts.
If the dry run still reports 24 lines, apply the reviewed correction explicitly:

```sh
node scripts/correct-payroll-categories.js --company 1 --branch 2 --date 2026-12-12 --service 98:washing --service 159:kuchambua --expected-count 24 --apply
```

The command locks and updates only the selected company/branch/date/service
lines currently classified as hairdressing (or legacy NULL). It changes only
`orders.service_type`, and verifies every other order field is unchanged before
committing. Prices, worker assignments, pay amounts, receipt numbers and receipt
header totals are preserved. A changed row count or unexpected catalog category
aborts the transaction. Do not rerun apply with the old expected count after a
successful correction; a fresh dry run should report zero remaining lines.

Checks: `node --test tests/payroll-correction.test.js`.
