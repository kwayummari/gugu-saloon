const connectionPoolWithRetry = require('../../database/db_connection');
const { timedQuery } = require('../../database/timed_query');
const { badRequest } = require('../../services/requestFilters');
async function getPermissions(req,res) {
  try {
    const roleId=Number(req.body.id);
    if(!Number.isSafeInteger(roleId)||roleId<1)badRequest('Choose a valid role.');
    const pool=(await connectionPoolWithRetry()).promise();
    const [permissions]=await timedQuery(pool,'SELECT p.* FROM permission p JOIN roles r ON r.id=p.roleId WHERE p.roleId=? AND r.companyId=? ORDER BY p.id',[roleId,req.user.companyId],'permissions');
    if(permissions.length){
      const menuIds=[...new Set(permissions.map(item=>item.menuId))];
      const [submenus]=await timedQuery(pool,'SELECT * FROM submenu WHERE menuId IN (?) ORDER BY id',[menuIds],'permission_submenus');
      const byMenu=new Map();
      for(const item of submenus){if(!byMenu.has(item.menuId))byMenu.set(item.menuId,[]);byMenu.get(item.menuId).push(item);}
      for(const item of permissions)item.submenu=byMenu.get(item.menuId)||[];
    }
    res.status(200).json({message:'Permissions fetched successfully',contents:permissions});
  }catch(error){
    if(!error.status)console.error('Permissions failed:',error.message);
    res.status(error.status||500).json({message:error.status?error.message:'Unable to load permissions.'});
  }
}
module.exports={getPermissions};
