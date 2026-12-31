/*
  Add AssessmentTypes columns that the backend queries but no earlier script created.
*/

USE CeriumSalesTools;
GO

IF COL_LENGTH('dbo.AssessmentTypes', 'AIPromptScope') IS NULL
    ALTER TABLE dbo.AssessmentTypes ADD AIPromptScope NVARCHAR(MAX) NULL;
GO

IF COL_LENGTH('dbo.AssessmentTypes', 'ResourceFolder') IS NULL
    ALTER TABLE dbo.AssessmentTypes ADD ResourceFolder NVARCHAR(500) NULL;
GO
