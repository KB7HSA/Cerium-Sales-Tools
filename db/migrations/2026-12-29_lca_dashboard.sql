-- LCA Dashboard: report snapshots (replaced on import), editable records and menu entries.
-- Safe to run more than once.

IF OBJECT_ID('dbo.LcaDeals') IS NULL
CREATE TABLE dbo.LcaDeals (
  rowId INT IDENTITY(1,1) PRIMARY KEY,
  wsId NVARCHAR(100) NOT NULL, dealName NVARCHAR(500) NOT NULL, customer NVARCHAR(300) NOT NULL, dealId FLOAT NULL,
  track NVARCHAR(200) NOT NULL, useCase NVARCHAR(300) NOT NULL, portfolio NVARCHAR(200) NOT NULL, program NVARCHAR(200) NULL,
  incentiveLevel NVARCHAR(200) NULL, bookingDate NVARCHAR(30) NOT NULL, bookingQuarter NVARCHAR(30) NOT NULL, bookingAmount FLOAT NOT NULL,
  eligibility NVARCHAR(100) NOT NULL, optIn NVARCHAR(100) NOT NULL, incentiveExpiry NVARCHAR(30) NOT NULL, maxIncentive FLOAT NOT NULL,
  highestStage NVARCHAR(100) NOT NULL, purchase NVARCHAR(50) NULL, onboard NVARCHAR(50) NULL, [implement] NVARCHAR(50) NULL,
  [use] NVARCHAR(50) NULL, engage NVARCHAR(50) NULL, adopt NVARCHAR(50) NULL, optimize NVARCHAR(50) NULL, renew NVARCHAR(50) NULL,
  daysInStage INT NOT NULL, dealNotes NVARCHAR(MAX) NULL, iqOnboard NVARCHAR(50) NULL, iqIntegrate NVARCHAR(50) NULL,
  iqAdopt NVARCHAR(50) NULL, iqAdoptComplete NVARCHAR(50) NULL, maxEstimated FLOAT NOT NULL
);

IF OBJECT_ID('dbo.LcaActivities') IS NULL
CREATE TABLE dbo.LcaActivities (
  rowId INT IDENTITY(1,1) PRIMARY KEY,
  activityId NVARCHAR(100) NOT NULL, customer NVARCHAR(300) NOT NULL, dealId FLOAT NOT NULL, activityType NVARCHAR(200) NOT NULL,
  track NVARCHAR(200) NOT NULL, useCase NVARCHAR(300) NOT NULL, stage NVARCHAR(100) NOT NULL, requested FLOAT NOT NULL,
  approved FLOAT NULL, claimApproved FLOAT NULL, paid FLOAT NULL, paymentDate NVARCHAR(30) NULL, expiry NVARCHAR(30) NOT NULL,
  [start] NVARCHAR(30) NOT NULL, dealEligibility NVARCHAR(100) NOT NULL, daysInStage FLOAT NOT NULL
);

IF OBJECT_ID('dbo.LcaInstallBase') IS NULL
CREATE TABLE dbo.LcaInstallBase (
  rowId INT IDENTITY(1,1) PRIMARY KEY,
  customer NVARCHAR(300) NULL, product NVARCHAR(200) NULL, [description] NVARCHAR(500) NULL, productFamily NVARCHAR(200) NULL,
  productGroup NVARCHAR(200) NULL, itemType NVARCHAR(100) NULL, contractStatus NVARCHAR(100) NOT NULL, serviceLevel NVARCHAR(200) NULL,
  majorMinor NVARCHAR(50) NOT NULL, ldos NVARCHAR(30) NULL, ldosale NVARCHAR(30) NULL, coverageEnd NVARCHAR(30) NULL,
  warrantyStatus NVARCHAR(100) NULL, [state] NVARCHAR(100) NULL, lines INT NOT NULL, qty FLOAT NOT NULL
);

IF OBJECT_ID('dbo.LcaConsumption') IS NULL
CREATE TABLE dbo.LcaConsumption (
  rowId INT IDENTITY(1,1) PRIMARY KEY,
  customer NVARCHAR(300) NOT NULL, subscription NVARCHAR(100) NOT NULL, product NVARCHAR(200) NOT NULL, [description] NVARCHAR(500) NULL,
  offerType NVARCHAR(200) NULL, majorMinor NVARCHAR(50) NOT NULL, [status] NVARCHAR(100) NOT NULL, health NVARCHAR(100) NOT NULL,
  nextTrueForward NVARCHAR(30) NOT NULL, endDate NVARCHAR(30) NOT NULL, billing NVARCHAR(100) NOT NULL, monthlyCost FLOAT NULL, qty FLOAT NULL
);

IF OBJECT_ID('dbo.LcaActivityDeals') IS NULL
CREATE TABLE dbo.LcaActivityDeals (
  rowId INT IDENTITY(1,1) PRIMARY KEY,
  wsId NVARCHAR(100) NOT NULL, dealName NVARCHAR(500) NOT NULL
);

IF OBJECT_ID('dbo.LcaActivityReport') IS NULL
CREATE TABLE dbo.LcaActivityReport (
  rowId INT IDENTITY(1,1) PRIMARY KEY,
  activityId NVARCHAR(100) NOT NULL, activityName NVARCHAR(500) NOT NULL, dealWsId NVARCHAR(100) NOT NULL, dealName NVARCHAR(500) NOT NULL,
  customer NVARCHAR(300) NOT NULL, track NVARCHAR(200) NOT NULL, subTrack NVARCHAR(300) NOT NULL, activityType NVARCHAR(200) NOT NULL,
  programType NVARCHAR(200) NOT NULL, activityGroup NVARCHAR(200) NULL, stage NVARCHAR(100) NOT NULL, dealEligibility NVARCHAR(100) NOT NULL,
  dealNotes NVARCHAR(MAX) NULL, bookingQuarter NVARCHAR(30) NOT NULL, fiscalYear NVARCHAR(30) NOT NULL, paymentStatus NVARCHAR(100) NULL,
  dealId FLOAT NOT NULL, requested FLOAT NOT NULL, approved FLOAT NULL, claimRequested FLOAT NULL, claimApproved FLOAT NULL,
  paymentAmount FLOAT NULL, bookingAmount FLOAT NOT NULL, daysInStage FLOAT NOT NULL, popCount FLOAT NOT NULL,
  stageChangeDate NVARCHAR(40) NOT NULL, expiry NVARCHAR(40) NOT NULL, submissionLimit NVARCHAR(40) NULL, startDate NVARCHAR(40) NOT NULL,
  endDate NVARCHAR(40) NULL, createdAt NVARCHAR(40) NOT NULL, updatedAt NVARCHAR(40) NOT NULL, paymentDate NVARCHAR(40) NULL,
  ineligibleDate NVARCHAR(40) NULL
);

IF OBJECT_ID('dbo.LcaImportLog') IS NULL
CREATE TABLE dbo.LcaImportLog (
  id INT IDENTITY(1,1) PRIMARY KEY,
  dataset NVARCHAR(50) NOT NULL, fileName NVARCHAR(300) NOT NULL, [rowCount] INT NOT NULL,
  importedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), importedBy NVARCHAR(255) NULL
);

IF OBJECT_ID('dbo.LcaPrograms') IS NULL
CREATE TABLE dbo.LcaPrograms (
  id INT IDENTITY(1,1) PRIMARY KEY,
  title NVARCHAR(255) NOT NULL, manufacturer NVARCHAR(255) NULL, programType NVARCHAR(100) NULL, [status] NVARCHAR(100) NULL,
  notes NVARCHAR(MAX) NULL, modified DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), modifiedBy NVARCHAR(255) NULL
);

IF OBJECT_ID('dbo.LcaStages') IS NULL
CREATE TABLE dbo.LcaStages (
  id INT IDENTITY(1,1) PRIMARY KEY,
  programId INT NOT NULL CONSTRAINT FK_LcaStages_Program REFERENCES dbo.LcaPrograms(id) ON DELETE CASCADE,
  title NVARCHAR(255) NOT NULL, track NVARCHAR(200) NULL, stageOrder FLOAT NULL, phase NVARCHAR(50) NULL,
  modified DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), modifiedBy NVARCHAR(255) NULL
);

IF OBJECT_ID('dbo.LcaOpportunities') IS NULL
CREATE TABLE dbo.LcaOpportunities (
  id INT IDENTITY(1,1) PRIMARY KEY,
  programId INT NULL CONSTRAINT FK_LcaOpportunities_Program REFERENCES dbo.LcaPrograms(id),
  stageId INT NULL,
  title NVARCHAR(255) NOT NULL, track NVARCHAR(200) NULL, customer NVARCHAR(300) NULL, externalId NVARCHAR(100) NULL,
  [owner] NVARCHAR(255) NULL, expected FLOAT NULL, claimed FLOAT NULL, paid FLOAT NULL, expiry NVARCHAR(10) NULL,
  nextStep NVARCHAR(500) NULL, nextStepDate NVARCHAR(10) NULL, notes NVARCHAR(MAX) NULL,
  modified DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), modifiedBy NVARCHAR(255) NULL
);

IF OBJECT_ID('dbo.LcaPlaybooks') IS NULL
CREATE TABLE dbo.LcaPlaybooks (
  id INT IDENTITY(1,1) PRIMARY KEY,
  title NVARCHAR(255) NOT NULL, manufacturer NVARCHAR(255) NULL, track NVARCHAR(300) NULL, documentName NVARCHAR(300) NULL,
  documentDate NVARCHAR(10) NULL, [status] NVARCHAR(100) NULL, stageList NVARCHAR(MAX) NULL, notes NVARCHAR(MAX) NULL,
  modified DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), modifiedBy NVARCHAR(255) NULL
);

IF OBJECT_ID('dbo.LcaPlaybookSteps') IS NULL
CREATE TABLE dbo.LcaPlaybookSteps (
  id INT IDENTITY(1,1) PRIMARY KEY,
  playbookId INT NOT NULL CONSTRAINT FK_LcaPlaybookSteps_Playbook REFERENCES dbo.LcaPlaybooks(id) ON DELETE CASCADE,
  title NVARCHAR(255) NOT NULL, track NVARCHAR(300) NULL, stage NVARCHAR(200) NULL, stageOrder FLOAT NULL, stepOrder FLOAT NULL,
  [type] NVARCHAR(100) NULL, details NVARCHAR(MAX) NULL, [owner] NVARCHAR(255) NULL, [required] BIT NOT NULL DEFAULT 0, [page] INT NULL,
  modified DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), modifiedBy NVARCHAR(255) NULL
);

IF OBJECT_ID('dbo.LcaStepProgress') IS NULL
CREATE TABLE dbo.LcaStepProgress (
  id INT IDENTITY(1,1) PRIMARY KEY,
  title NVARCHAR(255) NOT NULL, dealWsId NVARCHAR(100) NOT NULL, customer NVARCHAR(300) NULL, track NVARCHAR(300) NULL,
  stepId INT NOT NULL, playbookId INT NULL, stage NVARCHAR(200) NULL, [status] NVARCHAR(50) NULL, assignedTo NVARCHAR(255) NULL,
  dueDate NVARCHAR(10) NULL, completedOn NVARCHAR(10) NULL, notes NVARCHAR(MAX) NULL,
  modified DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), modifiedBy NVARCHAR(255) NULL
);

IF OBJECT_ID('dbo.MenuConfiguration') IS NOT NULL
INSERT INTO dbo.MenuConfiguration (MenuItemKey, DisplayName, ParentKey, IsVisible, IsProtected, SortOrder)
SELECT v.k, v.n, v.p, 1, 0, v.s
FROM (VALUES
  ('lca-dashboard', 'LCA Dashboard', NULL, 7),
  ('lca-overview', 'Overview', 'lca-dashboard', 1),
  ('lca-programs', 'Programs', 'lca-dashboard', 2),
  ('lca-activities', 'Activities', 'lca-dashboard', 3),
  ('lca-board', 'Track Board', 'lca-dashboard', 4),
  ('lca-reports', 'Progress Report', 'lca-dashboard', 5),
  ('lca-playbooks', 'Playbooks', 'lca-dashboard', 6),
  ('lca-customer', 'Customer Lookup', 'lca-dashboard', 7),
  ('lca-consumption', 'Over Consumed', 'lca-dashboard', 8),
  ('lca-import', 'Data Import', 'lca-dashboard', 9)
) AS v(k, n, p, s)
WHERE NOT EXISTS (SELECT 1 FROM dbo.MenuConfiguration m WHERE m.MenuItemKey = v.k);
