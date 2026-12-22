import { TestBed } from '@angular/core/testing';
import { AlertController } from '@ionic/angular';
import { vi } from 'vitest';

import { PERMISSION_COPY } from '../../pages/terminos/terminos.content';
import { type KeyValueStorage, KEY_VALUE_STORAGE } from '../storage/offline-cache.service';

import { EXPLAINED_KEY, PermissionPrimerService } from './permission-primer.service';

describe('PermissionPrimerService', () => {
  let data: Map<string, string>;
  let create: ReturnType<typeof vi.fn>;
  let service: PermissionPrimerService;

  beforeEach(() => {
    data = new Map();
    const storage: KeyValueStorage = {
      get: (k) => Promise.resolve(data.get(k) ?? null),
      set: (k, v) => {
        data.set(k, v);
        return Promise.resolve();
      },
      remove: (k) => {
        data.delete(k);
        return Promise.resolve();
      },
    };
    create = vi.fn(() =>
      Promise.resolve({ present: vi.fn(), onDidDismiss: () => Promise.resolve({ role: 'confirm' }) }),
    );
    TestBed.configureTestingModule({
      providers: [
        { provide: KEY_VALUE_STORAGE, useValue: storage },
        { provide: AlertController, useValue: { create } },
      ],
    });
    service = TestBed.inject(PermissionPrimerService);
  });

  it('muestra el aviso con su texto y un único botón «Continuar»', async () => {
    await service.explainOnce('location');
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        header: PERMISSION_COPY.location.header,
        message: PERMISSION_COPY.location.message,
        buttons: [{ text: 'Continuar', role: 'confirm' }],
      }),
    );
  });

  it('lo muestra una sola vez por tipo y lo recuerda en Preferences', async () => {
    await service.explainOnce('camera');
    await service.explainOnce('camera');
    expect(create).toHaveBeenCalledTimes(1);
    expect(JSON.parse(data.get(EXPLAINED_KEY) ?? '[]')).toEqual(['camera']);

    await service.explainOnce('location');
    expect(create).toHaveBeenCalledTimes(2);
    expect(JSON.parse(data.get(EXPLAINED_KEY) ?? '[]')).toEqual(['camera', 'location']);
  });

  it('no repite el aviso tras reiniciar la app (otro servicio, mismo almacenamiento)', async () => {
    await service.explainOnce('camera');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: KEY_VALUE_STORAGE,
          useValue: { get: (k: string) => Promise.resolve(data.get(k) ?? null), set: vi.fn(), remove: vi.fn() },
        },
        { provide: AlertController, useValue: { create } },
      ],
    });
    await TestBed.inject(PermissionPrimerService).explainOnce('camera');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('dos peticiones a la vez comparten un solo aviso', async () => {
    await Promise.all([service.explainOnce('camera'), service.explainOnce('camera')]);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('un valor guardado corrupto se ignora y el aviso se muestra', async () => {
    data.set(EXPLAINED_KEY, '{no es json');
    await service.explainOnce('camera');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('si fallan las alertas no lanza errores', async () => {
    create.mockRejectedValue(new Error('sin alertas'));
    await expect(service.explainOnce('camera')).resolves.toBeUndefined();
  });
});
