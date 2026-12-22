import { Worker } from '@notionhq/workers'
const worker = new Worker()
export default worker
worker.customBlock('salesCrm', {
  path: './blocks/hello-world', command: 'npx vite build', output: 'dist',
  name: 'Sales CRM', description: 'Browse accounts, opportunities, calls, and support tickets.',
  icon: { type: 'emoji', emoji: '💼' }, slashCommand: 'sales-crm', version: 1,
  grants: [
    { action: "page.read", resource: "data_sources" },
    { action: "page.insert", resource: ["data_source:activities", "data_source:journeyActions"] },
    { action: "page.update", resource: "data_source:journeyActions" },
    { action: "page.archive", resource: "data_source:journeyActions" },
    { action: "user.read", resource: "workspace" },
  ],
  dataSources: {
    journeyActions: {name:'Journey Actions', properties:{name:{name:'Action',type:'title'}, stage:{name:'Stage',type:'select'}, kind:{name:'Action Type',type:'select'}, details:{name:'Details',type:'rich_text'}}},
    activities: {name:'Activities', properties:{name:{name:'Activity',type:'title'}, date:{name:'Meeting date',type:'date'}, notes:{name:'Notes',type:'rich_text'}, account:{name:'Account',type:'relation'}, opportunity:{name:'Opportunity',type:'relation'}}},
    accounts: { name: 'Accounts', properties: {
      name: {name:'Account Name',type:'title'}, type:{name:'Account Type',type:'select'}, arr:{name:'ARR (USD)',type:'number'}, segment:{name:'Segment',type:'select'}, health:{name:'Account Health',type:'select'}, tier:{name:'Tier',type:'select'}, opportunities:{name:'Associated Opportunities',type:'relation'}, description:{name:'Description',type:'rich_text'}
    }},
    opportunities: { name: 'Opportunities', properties: {
      name:{name:'Deal Name',type:'title'}, stage:{name:'Stage',type:'select'}, value:{name:'Value',type:'number'}, forecast:{name:'Forecast Category',type:'select'}, owner:{name:'Owner',type:'rich_text'}, currency:{name:'Currency',type:'rich_text'}, accounts:{name:'Associated Accounts',type:'relation'}
    }},
    calls: {name:'Gong transcripts', properties:{name:{name:'Call title',type:'title'}, date:{name:'Call date',type:'date'}, accounts:{name:'Salesforce Accounts (Worker)',type:'relation'}, opportunities:{name:'Salesforce Opportunities (Worker)',type:'relation'}}},
    tickets: {name:'Zendesk tickets', properties:{name:{name:'Subject',type:'title'}, ticketId:{name:'Ticket ID',type:'rich_text'}, status:{name:'Status',type:'select'}, priority:{name:'Priority',type:'select'}, updated:{name:'Updated At',type:'date'}, created:{name:'Created At',type:'date'}}},
    ticketLinks: {name:'Zendesk ticket relationship index', properties:{name:{name:'Subject',type:'title'}, ticketId:{name:'Ticket ID',type:'rich_text'}, accounts:{name:'Salesforce Account',type:'relation'}, opportunities:{name:'Salesforce Opportunities',type:'relation'}}}
  }
})
