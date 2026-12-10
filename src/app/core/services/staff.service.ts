import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

/** The backend's own role names. The app calls these Admin and Trainer; the
 *  column stores 'admin' and 'instructor'. Kept in the backend's vocabulary
 *  here so the payloads need no translating. */
export type StaffRole = 'admin' | 'instructor';

export interface StaffMember {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: StaffRole;
  isActive: boolean;
  /** True while they are still on the temporary password — the admin list
   *  shows this so an account nobody has claimed is visible. */
  mustChangePassword: boolean;
  createdAt?: string;
}

/**
 * The temporary password is in this response because it is the only moment
 * it can be known: it is hashed on save and never retrievable again.
 * `emailSent` is false when delivery isn't configured, which is when the
 * admin has to pass it on by hand.
 */
export interface StaffCredentials {
  user: StaffMember;
  tempPassword: string;
  emailSent: boolean;
}

export interface CreateStaffPayload {
  firstName: string;
  lastName: string;
  email: string;
  role: StaffRole;
}

@Injectable({ providedIn: 'root' })
export class StaffService {
  private http = inject(HttpClient);
  private apiUrl = `${environment.apiUrl}/staff`;

  list(): Observable<StaffMember[]> {
    return this.http.get<StaffMember[]>(this.apiUrl, { withCredentials: true });
  }

  create(payload: CreateStaffPayload): Observable<StaffCredentials> {
    return this.http.post<StaffCredentials>(this.apiUrl, payload, { withCredentials: true });
  }

  update(
    id: string,
    changes: Partial<Pick<StaffMember, 'firstName' | 'lastName' | 'role' | 'isActive'>>
  ): Observable<StaffMember> {
    return this.http.patch<StaffMember>(`${this.apiUrl}/${id}`, changes, { withCredentials: true });
  }

  resetPassword(id: string): Observable<StaffCredentials> {
    return this.http.post<StaffCredentials>(
      `${this.apiUrl}/${id}/reset-password`,
      {},
      { withCredentials: true }
    );
  }
}
