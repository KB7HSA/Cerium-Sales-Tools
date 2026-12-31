-- Rename Dashboard to Sales Dashboard and promote the MSP dashboard to a top-level menu entry.
-- Safe to run more than once.

IF OBJECT_ID('dbo.MenuConfiguration') IS NOT NULL
BEGIN
  UPDATE dbo.MenuConfiguration SET DisplayName = 'Sales Dashboard', UpdatedAt = GETUTCDATE()
  WHERE MenuItemKey = 'dashboard' AND DisplayName = 'Dashboard';

  IF EXISTS (SELECT 1 FROM dbo.MenuConfiguration WHERE MenuItemKey = 'msp-services-dashboard' AND ParentKey = 'msp-services')
  BEGIN
    -- Place it just above the MSP Services group.
    DECLARE @sort INT = (SELECT SortOrder FROM dbo.MenuConfiguration WHERE MenuItemKey = 'msp-services');

    UPDATE dbo.MenuConfiguration SET SortOrder = SortOrder + 1
    WHERE ParentKey IS NULL AND SortOrder >= @sort;

    UPDATE dbo.MenuConfiguration
    SET ParentKey = NULL, DisplayName = 'MSP Dashboard', SortOrder = ISNULL(@sort, 2), UpdatedAt = GETUTCDATE()
    WHERE MenuItemKey = 'msp-services-dashboard';
  END
END
