const connectionPoolWithRetry=require('../../database/db_connection');
const {companyScope}=require('../../services/requestFilters');
const {timedQuery}=require('../../database/timed_query');
function roleList(withPermissions=false){return async(req,res)=>{
 try{
  const companyId=companyScope(req),pool=(await connectionPoolWithRetry()).promise();
  const [roles]=await timedQuery(pool,'SELECT * FROM roles WHERE companyId=? ORDER BY id',[companyId],'roles');
  if(withPermissions&&roles.length){
   const [permissions]=await timedQuery(pool,'SELECT * FROM permission WHERE roleId IN (?) ORDER BY id',[roles.map(role=>role.id)],'role_permissions');
   const byRole=new Map();for(const permission of permissions){if(!byRole.has(permission.roleId))byRole.set(permission.roleId,[]);byRole.get(permission.roleId).push(permission);}
   for(const role of roles)role.permissions=byRole.get(role.id)||[];
  }
  res.status(200).json({message:'Roles fetched successfully',roles});
 }catch(error){if(!error.status)console.error('Roles failed:',error.message);res.status(error.status||500).json({message:error.status?error.message:'Unable to load roles.'});}
};}
module.exports={roleList};
