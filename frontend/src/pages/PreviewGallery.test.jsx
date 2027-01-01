import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import PreviewGallery from './PreviewGallery';

jest.mock('./photoLibrary', () => ({ api: '/photos', Photo: ({ path, preview }) => <span>{path}/{preview ? 'preview' : 'thumbnail'}</span> }));

test('unit previews include shared and archived photos under the right owner without edit actions', () => {
  const unit = { type: 'unit', owner: 7, division: 'Kitchenette', id: 'unit-photo' };
  const condo = { type: 'condo', owner: 2, division: 'Pool', id: 'shared' };
  render(<PreviewGallery data={{ active: [unit, condo], archive: [{ ...unit, id: 'old' }, { ...condo, id: 'hidden' }] }} />);
  expect(screen.getByText('/photos/unit/7/unit-photo/thumbnail')).toBeVisible();
  expect(screen.getByText('/photos/unit/7/old/thumbnail')).toBeVisible();
  expect(screen.getByRole('button', { name: /Archived/ })).toHaveTextContent('1 photo');
  fireEvent.click(screen.getByText('Shared · Pool'));
  fireEvent.click(screen.getByText('/photos/condo/2/shared/thumbnail'));
  expect(screen.getByText('/photos/condo/2/shared/preview')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Edit|Upload|Delete|Download/ })).toBeNull();
});

test('condo previews use the owner path for unallocated pictures', () => {
  render(<PreviewGallery path="/photos/condo/2" data={{ active: [{ id: 'other' }] }} />);
  expect(screen.getByText('/photos/condo/2/other/thumbnail')).toBeVisible();
});
