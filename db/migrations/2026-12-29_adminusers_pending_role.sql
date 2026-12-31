/*
  Allow the 'pending' role on AdminUsers.

  New Microsoft 365 users are created as 'pending' until an admin approves them.
*/

USE CeriumSalesTools;
GO

IF EXISTS (SELECT * FROM sys.check_constraints WHERE name = 'CK_AdminUsers_Role')
    ALTER TABLE dbo.AdminUsers DROP CONSTRAINT CK_AdminUsers_Role;
GO

ALTER TABLE dbo.AdminUsers
    ADD CONSTRAINT CK_AdminUsers_Role CHECK (RoleName IN ('admin', 'manager', 'user', 'pending'));
GO
