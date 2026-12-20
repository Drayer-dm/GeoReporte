import { TestBed } from '@angular/core/testing';

import type { ReportWithDistance } from '../../core/state/reports.store';

import { ReportRowComponent } from './report-row.component';

describe('ReportRowComponent', () => {
  it('se crea', async () => {
    await TestBed.configureTestingModule({ imports: [ReportRowComponent] }).compileComponents();
    const fixture = TestBed.createComponent(ReportRowComponent);
    const report: ReportWithDistance = {
      id: '1',
      folio: 'GR-0001',
      ownerId: 'sistema-georeporte',
      category: 'bache',
      title: 'Bache grande',
      description: '',
      status: 'pendiente',
      sync: 'pendiente',
      lat: 0,
      lng: 0,
      accuracyM: 5,
      address: 'Calle 1',
      createdAt: '2026-01-01T00:00:00Z',
      distanceM: 120,
    };
    fixture.componentRef.setInput('report', report);
    await fixture.whenStable();
    expect(fixture.componentInstance).toBeTruthy();
    expect(fixture.nativeElement.textContent).toContain('En cola');
  });
});
