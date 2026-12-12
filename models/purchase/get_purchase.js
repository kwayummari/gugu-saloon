const connectionPoolWithRetry=require('../../database/db_connection');
const {companyScope,badRequest}=require('../../services/requestFilters');
const {timedQuery}=require('../../database/timed_query');
const queries=require('../../database/queries');
async function getPurchase(req,res){try{
 const companyId=companyScope(req),supplierId=Number(req.body.supplierId);
 if(!Number.isSafeInteger(supplierId)||supplierId<0)badRequest('Choose a valid supplier.');
 const pool=(await connectionPoolWithRetry()).promise();
 const [orders]=await timedQuery(pool,queries.get_order,[companyId,supplierId,0],'purchases');
 if(orders.length){
  const branchIds=[...new Set(orders.map(order=>order.branchId))],inventoryIds=[...new Set(orders.map(order=>order.inventoryId))];
  const [branches]=await timedQuery(pool,'SELECT * FROM branch WHERE companyId=? AND id IN (?)',[companyId,branchIds],'purchase_branches');
  const [inventory]=await timedQuery(pool,'SELECT * FROM inventory WHERE companyId=? AND id IN (?)',[companyId,inventoryIds],'purchase_inventory');
  const branchMap=new Map(branches.map(item=>[item.id,item])),inventoryMap=new Map(inventory.map(item=>[item.id,item]));
  for(const order of orders){order.branchDetails=branchMap.get(order.branchId);order.inventoryDetails=inventoryMap.get(order.inventoryId);}
 }
 res.status(200).json({message:'Orders fetched successfully',orders});
}catch(error){if(!error.status)console.error('Purchases failed:',error.message);res.status(error.status||500).json({message:error.status?error.message:'Unable to load purchases.'});}}
module.exports={getPurchase};
