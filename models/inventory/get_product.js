const connectionPoolWithRetry = require('../../database/db_connection');
const { companyScope } = require('../../services/requestFilters');
const { timedQuery } = require('../../database/timed_query');
const queries = require('../../database/queries');
async function getProducts(req,res) {
  try {
    const companyId=companyScope(req);
    const pool=(await connectionPoolWithRetry()).promise();
    const [products]=await timedQuery(pool,queries.get_products,[companyId],'inventory');
    res.status(200).json({message:'Taarifa za bidhaa zimepatikana',products});
  } catch(error) {
    if(!error.status)console.error('Inventory failed:',error.message);
    res.status(error.status||500).json({message:error.status?error.message:'Unable to load inventory.'});
  }
}
module.exports={getProducts};
