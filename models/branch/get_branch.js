const connectionPoolWithRetry=require('../../database/db_connection');
const {companyScope}=require('../../services/requestFilters');
const {businessDate}=require('../../services/orderService');
const {timedQuery}=require('../../database/timed_query');
const queries=require('../../database/queries');
async function getBranch(req,res){try{
 const companyId=companyScope(req),pool=(await connectionPoolWithRetry()).promise();
 const [branch]=await timedQuery(pool,queries.getBranch,[companyId],'branches');
 res.status(200).json({message:'Branches fetched successfully',branch,businessDate:businessDate(),timeZone:'Africa/Dar_es_Salaam'});
}catch(error){if(!error.status)console.error('Branches failed:',error.message);res.status(error.status||500).json({message:error.status?error.message:'Unable to load branches.'});}}
module.exports={getBranch};
