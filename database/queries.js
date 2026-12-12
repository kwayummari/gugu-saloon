const { workerRoleSql } = require('../services/workerRoles');
// Shared SQL keeps daily and date-range report calculations identical.
const orderReportQuery = `WITH FilteredOrders AS (
 SELECT o.id AS orderLineId, o.hairDresserId, hd.name AS hairDresserName,
 o.name AS orderName, o.date AS orderDate, o.receiptNumber,
 p.service_type AS serviceType, p.name AS serviceName, p.name AS hairstyleName,
 p.hairDresserAmount, p.officeAmount, p.description, p.costOfHair, p.vishanga, p.amount
 FROM orders o JOIN order_service_prices p ON p.order_line_id=o.id
 JOIN hairdresser hd ON hd.id=o.hairDresserId LEFT JOIN shifts sh ON sh.id=o.shift_id
 WHERE o.companyId=? AND o.branchId=? AND COALESCE(sh.shift_type,'full_day') IN (?)
 AND o.date >= ? AND o.date < DATE_ADD(?, INTERVAL 1 DAY)
), ExpensesTotal AS (
 SELECT COALESCE(SUM(amount),0) AS actualExpenses FROM expenses
 WHERE companyId=? AND branchId=? AND date >= ? AND date < DATE_ADD(?, INTERVAL 1 DAY)
)
SELECT f.*,
 SUM(hairDresserAmount) OVER (PARTITION BY hairDresserId) AS totalHairDresserAmount,
 SUM(officeAmount) OVER (PARTITION BY hairDresserId) AS totalOfficeAmount,
 COALESCE(SUM(officeAmount) OVER (),0) AS overallTotalOfficeAmount,
 COALESCE(SUM(hairDresserAmount) OVER (),0) AS overallTotalHairDresserAmount,
 COALESCE(SUM(costOfHair) OVER (),0) AS overallTotalCostOfHair, COALESCE(SUM(vishanga) OVER (),0) AS overallTotalVishanga,
 COALESCE(SUM(amount) OVER (),0) AS overallTotalAmountPaid,
 e.actualExpenses, e.actualExpenses AS overallTotalExpenses,
 COALESCE(SUM(officeAmount) OVER (),0) - e.actualExpenses AS actualTotalProfit
 FROM ExpensesTotal e LEFT JOIN FilteredOrders f ON TRUE ORDER BY hairDresserName,orderDate,orderLineId`;

const queries = {
  getAllUsers: `
  SELECT user.*, branch.name AS branch_name, roles.name AS role_name
  FROM user
  INNER JOIN branch ON user.branch = branch.id
  INNER JOIN roles ON user.role = roles.id
  WHERE user.role != 1;
`,
  getAllUsersByCompany: `SELECT user.*, branch.name AS branch_name, roles.name AS role_name,
       (SELECT COUNT(*) 
        FROM user 
        WHERE user.role != 1 AND user.companyId = '1') AS totalUsers
FROM user
INNER JOIN branch ON user.branch = branch.id
INNER JOIN roles ON user.role = roles.id
WHERE user.role != 1 AND user.companyId = '1';
`,
  getAllCustomersCount: `
SELECT COUNT(DISTINCT COALESCE(o.order_id, -o.id)) AS customerCount
FROM orders o
LEFT JOIN shifts sh ON o.shift_id = sh.id
WHERE o.date >= ? AND o.date < DATE_ADD(?, INTERVAL 1 DAY)
  AND o.companyId = ?
  AND o.branchId = ?
  AND COALESCE(sh.shift_type, 'full_day') IN (?)
`,

  getAllCustomers: `SELECT MIN(o.name) AS orderName, MIN(o.date) AS date, MIN(o.phone) AS phone,
    GROUP_CONCAT(hs.name ORDER BY o.id SEPARATOR ', ') AS hairStyleName,
    SUM(hs.amount) AS hairStyleAmount, MIN(o.receiptNumber) AS receiptNumber
    FROM orders o JOIN order_service_prices hs ON hs.order_line_id = o.id
    WHERE o.companyId = ? AND o.branchId = ?
    GROUP BY COALESCE(o.order_id, -o.id)
    ORDER BY MIN(o.date) DESC, MIN(o.id) DESC`,
  getUserById: "SELECT * FROM hairdresser WHERE id = ?",
  login: "SELECT * FROM user WHERE email = ? OR phone = ?",
  insertLoginHistory: "INSERT INTO login_history (user_id, user_name, user_type, login_time, ip_address, user_agent, status, sms_sent, sms_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  register_user:
    "INSERT INTO user (fullname, phone, email, branch, role, password, companyId) VALUES (?, ?, ?, ?, ?, ?, ?)",
  check_user_existence:
    "SELECT * FROM user WHERE fullname = ? OR phone = ? OR email = ? LIMIT 1",
  getPermissions: "SELECT * FROM permission WHERE roleId = ?",
  getRolesById: "SELECT * FROM roles WHERE id = ?",
  getBranch: "SELECT * FROM branch WHERE companyId = ? AND is_active = TRUE",
  check_role_existence:
    "SELECT * FROM roles WHERE name = ? AND companyId = ? LIMIT 1",
  edit_role: "UPDATE roles SET name = ? WHERE id = ?",
  edit_product:
    "UPDATE inventory SET name = ?, description = ?, quantity = ?, buyingPrice = ?, sellingPrice = ?, branchId = ?, companyId = ?, userId = ? WHERE id = ?",
  deleteUser: "DELETE FROM user WHERE id = ?",
  check_branch_existence:
    "SELECT * FROM branch WHERE name = ? AND companyId = ? LIMIT 1",
  check_branch_user_existence: "SELECT * FROM user WHERE branch = ? LIMIT 1",
  check_role_user_existence: "SELECT * FROM user WHERE role = ? LIMIT 1",
  register_role: "INSERT INTO roles (name, companyId) VALUES (?, ?)",
  register_expense_type:
    "INSERT INTO expenses_type (name, companyId) VALUES (?, ?)",
  register_branch: "INSERT INTO branch (name, companyId) VALUES (?, ?)",
  edit_branch: "UPDATE branch SET name = ? WHERE id = ?",
  deleteBranch: "DELETE FROM branch WHERE id = ?",
  deleteRole: "DELETE FROM roles WHERE id = ?",
  delete_expenses_type: "DELETE FROM expenses_type WHERE id = ?",
  register_permission:
    "INSERT INTO permission (name, roleId, menuId) VALUES (?, ?, ?)",
  edit_user:
    "UPDATE user SET fullname = ?, phone = ?, email = ?, branch = ?, role = ?, password = ? WHERE id = ?",
  check_supplier_existence:
    "SELECT * FROM supplier WHERE name = ? AND companyId = ? LIMIT 1",
  register_supplier:
    "INSERT INTO supplier (name, phone, tin, location, branch, companyId) VALUES (?, ?, ?, ?, ?, ?)",
  getSupplier: "SELECT * FROM supplier WHERE companyId = ?",
  check_supplier_user_existence:
    "SELECT * FROM inventory WHERE supplierId = ? LIMIT 1",
  deleteSupplier: "DELETE FROM supplier WHERE id = ?",
  edit_supplier:
    "UPDATE supplier SET name = ?, phone = ?, tin = ?, location = ?, branch = ?, companyId = ?  WHERE id = ?",
  check_inventory_existence:
    "SELECT * FROM inventory WHERE name = ? AND branchId = ? AND companyId = ? LIMIT 1",
  check_inventory_existence_for_deleting:
    "SELECT * FROM inventory WHERE id = ? LIMIT 1",
  register_product:
    "INSERT INTO inventory (name, description, quantity, buyingPrice, sellingPrice, branchId, companyId, userId) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  get_products: `SELECT i.*,COALESCE(b.name,'Tawi halikupatikana') AS branch FROM inventory i LEFT JOIN branch b ON b.id=i.branchId AND b.companyId=i.companyId WHERE i.companyId=?`,
  getTax: "SELECT * FROM tax",
  deleteProduct: "DELETE FROM inventory WHERE id = ?",
  get_order:
    "SELECT * FROM purchase WHERE companyId = ? AND supplierId = ? AND status = ?",
  get_branch: "SELECT * FROM branch WHERE companyId = ? AND id = ?",
  get_inventory: "SELECT * FROM inventory WHERE id = ?",
  getHairDresserById: `SELECT w.id AS hairdresserId, w.name AS hairDresserName, w.worker_role
    FROM hairStyle s JOIN hairdresser w ON w.branchId=s.branchId AND w.companyId=s.companyId
    WHERE s.id=? AND w.companyId=? AND w.branchId=? AND w.worker_role = ${workerRoleSql()} ORDER BY w.name, w.id`,
  check_delete_hairdresser_existence:
    "SELECT * FROM hairdresser WHERE id = ? LIMIT 1",
  delete_Hairdresser: "DELETE FROM hairdresser WHERE id = ?",
  delete_hairdressing: "DELETE FROM hairDressing WHERE hairdresserId = ?",
  check_hairStyle_existence_byId:
    "SELECT * FROM hairDressing WHERE hairStyleId = ? LIMIT 1",
  deleteMsuko: "DELETE FROM hairStyle WHERE id = ?",
  getHairStyles: "SELECT * FROM hairStyle WHERE companyId = ? AND branchId = ?",
  getPayroll: `SELECT o.hairDresserId, o.hairDresserId AS workerId, DATE_FORMAT(o.date, '%Y-%m-%d') AS date,
    h.name AS hairDresserName, h.name AS workerName, hs.service_type AS serviceType,
    SUM(hs.hairDresserAmount) AS totalHairDresserAmount, SUM(hs.hairDresserAmount) AS totalPay,
    COUNT(*) AS serviceCount
    FROM orders o JOIN hairdresser h ON o.hairDresserId = h.id
    JOIN order_service_prices hs ON hs.order_line_id = o.id
    WHERE o.companyId = ? AND o.branchId = ? AND o.date = ? AND hs.service_type = ?
    GROUP BY o.hairDresserId, h.name, o.date, hs.service_type ORDER BY h.name ASC`,

  getOrders: orderReportQuery,
  getOrdersByRange: orderReportQuery,

  getExpensesByRange: `SELECT 
  e.*, 
  expenses_type.name AS expenseTypeName, 
  branch.name AS branchName
FROM 
  expenses e
JOIN 
  expenses_type ON e.expense_type_id = expenses_type.id
JOIN 
  branch ON e.branchId = branch.id
WHERE 
  e.companyId = ? 
  AND e.branchId = ? 
  AND e.date >= ? AND e.date < DATE_ADD(?, INTERVAL 1 DAY)`,
  getHairstyleById: "SELECT * FROM hairStyle WHERE id = ?",
  get_hairdressing: `SELECT w.id, w.id AS hairdresserId, w.name AS hairDresserName, 1 AS status
    FROM hairStyle s JOIN hairdresser w ON w.branchId=s.branchId AND w.companyId=s.companyId
    WHERE s.id=? AND w.worker_role = ${workerRoleSql()} ORDER BY w.name,w.id`,
  get_hairdressing2: `SELECT s.id, s.id AS hairStyleId, s.name AS hairStyleName, 1 AS status
    FROM hairdresser w JOIN hairStyle s ON s.companyId=w.companyId AND s.branchId=w.branchId
    WHERE w.id=? AND w.worker_role = ${workerRoleSql()} ORDER BY s.name,s.id`,
  getExpenses: "SELECT * FROM expenses_type WHERE companyId = ?",
  addExpensesWithShift:
    "INSERT INTO expenses (expense_type_id, amount, description, companyId, branchId, date, shift_id) VALUES (?, ?, ?, ?, ?, ?, ?)",

  // Shift Management Queries
  getUserShiftType: "SELECT shift_type FROM user WHERE id = ?",

  // SMS Alert Settings Queries
  getBranchSmsAlertSettings:
    "SELECT name, sms_alert_interval_minutes, sms_alert_template, sms_alert_last_sent_at FROM branch WHERE id = ?",
  updateBranchSmsAlertSettings:
    "UPDATE branch SET sms_alert_interval_minutes = ?, sms_alert_template = ? WHERE id = ?",

  // Admin Settings Queries
  getAdminSettings: "SELECT admin_phone FROM company_settings WHERE id = 1",
  upsertAdminSettings:
    "INSERT INTO company_settings (id, admin_phone) VALUES (1, ?) ON DUPLICATE KEY UPDATE admin_phone = VALUES(admin_phone)",

  getActiveShift: `SELECT * FROM shifts
    WHERE branch_id = ? AND status = 'active'
    ORDER BY start_time DESC LIMIT 1`,

  getActiveShiftForManager: `SELECT * FROM shifts
    WHERE branch_id = ? AND manager_id = ? AND status = 'active'
    ORDER BY start_time DESC LIMIT 1`,

  createShift: `INSERT INTO shifts 
    (branch_id, manager_id, manager_name, shift_type, start_time, status) 
    VALUES (?, ?, ?, ?, ?, 'active')`,

  endShift: `UPDATE shifts SET 
    status = 'ended',
    end_time = ?,
    total_orders = ?,
    total_revenue = ?,
    total_hairdresser_amount = ?,
    total_office_amount = ?,
    total_cost_of_hair = ?,
    total_vishanga = ?,
    total_expenses = ?,
    net_profit = ?
    WHERE id = ?`,

  getShiftStatistics: `SELECT 
    COUNT(DISTINCT COALESCE(o.order_id, -o.id)) as orderCount,
    COALESCE(SUM(hs.amount), 0) as totalRevenue,
    COALESCE(SUM(hs.hairDresserAmount), 0) as totalHairDresserAmount,
    COALESCE(SUM(hs.officeAmount), 0) as totalOfficeAmount,
    COALESCE(SUM(hs.costOfHair), 0) as totalCostOfHair,
    COALESCE(SUM(hs.vishanga), 0) as totalVishanga
    FROM orders o
    JOIN order_service_prices hs ON o.id = hs.order_line_id
    WHERE o.shift_id = ?`,

  getShiftExpenses: `SELECT COALESCE(SUM(amount), 0) as totalExpenses 
    FROM expenses 
    WHERE shift_id = ?`,

  getShiftById: "SELECT * FROM shifts WHERE id = ?",

  getCurrentShiftOrders: `SELECT o.*, hs.name as hairStyleName, hs.amount, hd.name as hairDresserName
    FROM orders o
    JOIN order_service_prices hs ON o.id = hs.order_line_id
    JOIN hairdresser hd ON o.hairDresserId = hd.id
    WHERE o.shift_id = ?
    ORDER BY o.created_at DESC`

};

module.exports = queries;
