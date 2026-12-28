import React from 'react';
import GroupAlertsPage from '@/pages/AlertsPage/GroupAlertsPage';

/** Keep rule configuration on the same API and calculation path as the alert center. */
const ThresholdConfigPage: React.FC = () => <GroupAlertsPage mode="config" />;

export default ThresholdConfigPage;
