import add from '@material-design-icons/svg/filled/add.svg?raw';
import arrowBack from '@material-design-icons/svg/filled/arrow_back.svg?raw';
import business from '@material-design-icons/svg/filled/business.svg?raw';
import camera from '@material-design-icons/svg/filled/photo_camera.svg?raw';
import close from '@material-design-icons/svg/filled/close.svg?raw';
import cloudOff from '@material-design-icons/svg/filled/cloud_off.svg?raw';
import coffee from '@material-design-icons/svg/filled/local_cafe.svg?raw';
import errorOutline from '@material-design-icons/svg/filled/error_outline.svg?raw';
import explore from '@material-design-icons/svg/filled/explore.svg?raw';
import event from '@material-design-icons/svg/filled/event.svg?raw';
import history from '@material-design-icons/svg/filled/history.svg?raw';
import info from '@material-design-icons/svg/outlined/info.svg?raw';
import installMobile from '@material-design-icons/svg/filled/install_mobile.svg?raw';
import layers from '@material-design-icons/svg/filled/layers.svg?raw';
import locationOn from '@material-design-icons/svg/filled/location_on.svg?raw';
import myLocation from '@material-design-icons/svg/filled/my_location.svg?raw';
import notificationsOff from '@material-design-icons/svg/filled/notifications_off.svg?raw';
import openInNew from '@material-design-icons/svg/filled/open_in_new.svg?raw';
import publicIcon from '@material-design-icons/svg/filled/public.svg?raw';
import remove from '@material-design-icons/svg/filled/remove.svg?raw';
import refresh from '@material-design-icons/svg/filled/refresh.svg?raw';
import rocketLaunch from '@material-design-icons/svg/filled/rocket_launch.svg?raw';
import schedule from '@material-design-icons/svg/filled/schedule.svg?raw';
import search from '@material-design-icons/svg/filled/search.svg?raw';
import settings from '@material-design-icons/svg/filled/settings.svg?raw';
import speed from '@material-design-icons/svg/filled/fast_forward.svg?raw';
import star from '@material-design-icons/svg/filled/star.svg?raw';
import starBorder from '@material-design-icons/svg/filled/star_border.svg?raw';
import visibility from '@material-design-icons/svg/filled/visibility.svg?raw';
import wifiOff from '@material-design-icons/svg/filled/wifi_off.svg?raw';

// Material Icons (Apache-2.0), inlined at build time.
const ICONS = {
  add, arrowBack, business, camera, close, cloudOff, coffee, errorOutline, event, explore, history, info, installMobile, layers, locationOn, myLocation, notificationsOff,
  openInNew, public: publicIcon, refresh, remove, rocketLaunch, schedule, search, settings, speed, star, starBorder, visibility, wifiOff,
};

export type IconName = keyof typeof ICONS;

export function Icon({ name, class: className = '' }: { name: IconName; class?: string }) {
  return <span class={`icon ${className}`} aria-hidden="true" data-icon={name} dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}
