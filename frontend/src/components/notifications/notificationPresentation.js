import { BanknotesIcon, BellIcon, CalendarDaysIcon, CurrencyDollarIcon, SparklesIcon, StarIcon, WrenchScrewdriverIcon } from '@heroicons/react/24/outline';

const TYPES = {
  front_desk_booking: { Icon: CalendarDaysIcon, title: 'New Booking' },
  payment_received: { Icon: CurrencyDollarIcon },
  money_sent: { Icon: BanknotesIcon, title: 'Airbnb — Money Sent' },
  review_received: { Icon: StarIcon, title: 'Guest wrote a review' },
  review_published: { Icon: StarIcon, title: 'New Review' },
  service_job_completed: { Icon: WrenchScrewdriverIcon, title: 'Service job completed' },
  cleaning_completed: { Icon: SparklesIcon, title: 'Cleaning completed' },
  reservation_change_requested: { Icon: CalendarDaysIcon, title: 'Reservation change requested' },
  reservation_confirmed: { Icon: CalendarDaysIcon, title: 'Reservation confirmed' },
};

export function notificationPresentation(item) {
  const known = Object.prototype.hasOwnProperty.call(TYPES, item.notification_type);
  return known ? { title: item.title, ...TYPES[item.notification_type], key: item.notification_type }
    : { Icon: BellIcon, title: item.title || 'New notification', key: 'default' };
}
