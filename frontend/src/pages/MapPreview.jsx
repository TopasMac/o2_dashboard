import React from 'react';

const position = pin => pin.latitude + ',' + pin.longitude;

export const mapUrl = pin => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(position(pin));

export default function MapPreview({ pin }) {
  return <iframe title="Condo location" width="100%" height="156" style={{ border: 0, borderRadius: 6 }}
    referrerPolicy="no-referrer" src={'https://www.google.com/maps?q=' + encodeURIComponent(position(pin)) + '&z=17&output=embed'} />;
}
