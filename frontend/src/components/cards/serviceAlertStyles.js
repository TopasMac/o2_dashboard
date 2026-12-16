import ElectricBoltRoundedIcon from '@mui/icons-material/ElectricBoltRounded';
import HomeRoundedIcon from '@mui/icons-material/HomeRounded';
import WaterDropOutlinedIcon from '@mui/icons-material/WaterDropOutlined';
import WifiRoundedIcon from '@mui/icons-material/WifiRounded';

export const SERVICE_ALERT_STYLES = {
  CFE: { color: '#d8a600', icon: ElectricBoltRoundedIcon },
  HOA: { color: '#1E8279', icon: HomeRoundedIcon },
  Internet: { color: '#735aa8', icon: WifiRoundedIcon },
  Water: { color: '#2878bd', icon: WaterDropOutlinedIcon },
};

export const DEADLINE_PILL_STYLES = {
  overdue: { color: '#a12732', background: '#fff0f1', border: '#d55b65' },
  today: { color: '#a51f2a', background: '#ffdfe2', border: '#ef4d62' },
  tomorrow: { color: '#9a5d00', background: '#fff3d8', border: '#e9a61a' },
  later: { color: '#315d58', background: '#edf5f3', border: '#9abdb8' },
};
