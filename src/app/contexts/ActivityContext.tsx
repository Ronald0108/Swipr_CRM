'use client';

import { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { Lead } from '../data/leads';
import { useAuth } from './AuthContext';
import { useOrganization } from './OrganizationContext';
import { useLeads } from './LeadsContext';
import { ActivityType, ActivityFilter, LeadActivity } from '../types/activity';
import {
  fetchLeadActivities,
  fetchGmailLeadMessages,
  fetchRecentActivities,
  insertLeadActivity,
  deleteLeadActivity,
} from '../services/activityService';
import { actionMeta } from '../lib/constants';

export interface ActivityItem {
  id: string;
  leadId: string;
  action: ActivityType;
  leadName: string;
  company: string;
  timestamp: Date;
  gmailMessageRowId?: string;
  metadata?: Record<string, unknown>;
}

interface ActivityContextType {
  activityLog: ActivityItem[];
  setActivityLog: React.Dispatch<React.SetStateAction<ActivityItem[]>>;
  leadActivityItems: ActivityItem[];
  setLeadActivityItems: React.Dispatch<React.SetStateAction<ActivityItem[]>>;
  detailActivityFilter: ActivityFilter;
  setDetailActivityFilter: React.Dispatch<React.SetStateAction<ActivityFilter>>;
  addActivity: (action: ActivityType, lead: Lead, metadata?: Record<string, unknown>) => Promise<void>;
  refreshLeadActivities: (leadId: string, filter: ActivityFilter) => Promise<void>;
  getLocalLeadActivityItems: (leadId: string) => ActivityItem[];
  statsCount: { connected: number; lost: number; voicemail: number; next: number };
  setStatsCount: React.Dispatch<React.SetStateAction<{ connected: number; lost: number; voicemail: number; next: number }>>;
  getLeadStatusLabel: (lead: Lead) => string;
}

const ActivityContext = createContext<ActivityContextType | null>(null);
const STATUS_ACTIONS: ActivityType[] = ['connected', 'lost', 'voicemail', 'next'];

export function useActivity() {
  const ctx = useContext(ActivityContext);
  if (!ctx) throw new Error('useActivity must be used within ActivityProvider');
  return ctx;
}

export function ActivityProvider({ children }: { children: React.ReactNode }) {
  const { session, demoMode } = useAuth();
  const { activeOrganization } = useOrganization();
  const { leads, leadsLoading } = useLeads();

  const [activityLog, setActivityLog] = useState<ActivityItem[]>([]);
  const [leadActivityItems, setLeadActivityItems] = useState<ActivityItem[]>([]);
  const leadActivityRequest = useRef(0);
  const [detailActivityFilter, setDetailActivityFilter] = useState<ActivityFilter>('all');
  const [statsCount, setStatsCount] = useState({ connected: 0, lost: 0, voicemail: 0, next: 0 });

  const mapActivitiesToItems = useCallback((activities: LeadActivity[], availableLeads: Lead[]) => {
    return activities.flatMap((activity) => {
      const lead = availableLeads.find((item) => item.id === activity.leadId);
      if (!lead) return [];
      return {
        id: activity.id,
        leadId: activity.leadId,
        action: activity.activityType,
        leadName: lead.name,
        company: lead.company,
        timestamp: new Date(activity.createdAt),
        metadata: activity.metadata,
      };
    });
  }, []);

  const getLocalLeadActivityItems = useCallback((leadId: string) => {
    return activityLog.filter((item) => item.leadId === leadId);
  }, [activityLog]);

  const refreshLeadActivities = useCallback(async (leadId: string, filter: ActivityFilter) => {
    const request = ++leadActivityRequest.current;
    if (!session || !activeOrganization) { setLeadActivityItems(getLocalLeadActivityItems(leadId)); return; }
    try {
      const [activities, gmailMessages] = await Promise.all([
        fetchLeadActivities(activeOrganization.id, leadId, filter, 200),
        filter === 'statuses' || filter === 'calls'
          ? Promise.resolve([])
          : fetchGmailLeadMessages(activeOrganization.id, leadId, 200),
      ]);
      const activityItems = mapActivitiesToItems(activities, leads);
      const gmailItems: ActivityItem[] = gmailMessages.map((message) => ({
        id: `gmail-${message.id}`,
        gmailMessageRowId: message.id,
        leadId: message.lead_id,
        action: 'email',
        leadName: leads.find((lead) => lead.id === message.lead_id)?.name ?? '',
        company: leads.find((lead) => lead.id === message.lead_id)?.company ?? '',
        timestamp: new Date(message.sent_at),
        metadata: {
          source: 'gmail',
          direction: message.direction,
          from: message.from_address,
          to: message.to_addresses,
          subject: message.subject,
          threadId: message.thread_id,
        },
      }));
      const mergedItems = [...activityItems, ...gmailItems]
        .sort((left, right) => right.timestamp.getTime() - left.timestamp.getTime());
      if (request !== leadActivityRequest.current) return;
      if (mergedItems.length === 0) { setLeadActivityItems(getLocalLeadActivityItems(leadId)); return; }
      setLeadActivityItems(mergedItems);
    } catch (error) {
      if (request !== leadActivityRequest.current) return;
      console.error('Error fetching lead activities:', error);
      setLeadActivityItems(getLocalLeadActivityItems(leadId));
    }
  }, [getLocalLeadActivityItems, leads, mapActivitiesToItems, session, activeOrganization]);

  const addActivity = useCallback(async (action: ActivityType, lead: Lead, metadata: Record<string, unknown> = {}) => {
    const isStatusAction = STATUS_ACTIONS.includes(action);
    const existingIndex = isStatusAction
      ? activityLog.findIndex(item => item.leadId === lead.id && STATUS_ACTIONS.includes(item.action))
      : -1;

    if (isStatusAction && existingIndex !== -1) {
      const existingItem = activityLog[existingIndex];
      // Update local state: change action and timestamp, then move it to the top
      setActivityLog((prev) => {
        const next = [...prev];
        const updatedItem: ActivityItem = {
          ...existingItem,
          action,
          timestamp: new Date(),
        };
        next.splice(existingIndex, 1);
        return [updatedItem, ...next];
      });

      if (!session || !activeOrganization) return;
      try {
        if (existingItem.id && !existingItem.id.includes('-0.')) {
          await deleteLeadActivity(existingItem.id);
        }
        const newDbItem = await insertLeadActivity(session.user.id, activeOrganization.id, lead.id, action, metadata);
        setActivityLog(prev => prev.map(item => item.id === existingItem.id ? { ...item, id: newDbItem.id } : item));
      } catch (error) {
        console.error('Error updating status activity:', error);
      }
    } else {
      // Normal flow: create new chronological activity log entry
      const nextItem: ActivityItem = {
        id: `${Date.now()}-${Math.random()}`, leadId: lead.id, action,
        leadName: lead.name, company: lead.company, timestamp: new Date(),
        ...(demoMode ? { metadata } : {}),
      };
      setActivityLog((prev) => [nextItem, ...prev].slice(0, 80));
      if (!session || !activeOrganization) return;
      try {
        await insertLeadActivity(session.user.id, activeOrganization.id, lead.id, action, metadata);
      } catch (error) {
        console.error('Error adding activity:', error);
      }
    }
  }, [activityLog, session, activeOrganization, demoMode]);

  const getLeadStatusLabel = useCallback((lead: Lead) => {
    const latestStatus = activityLog.find((item) => item.leadId === lead.id && STATUS_ACTIONS.includes(item.action));
    return latestStatus ? actionMeta[latestStatus.action].label : 'None';
  }, [activityLog]);

  useEffect(() => {
    if (demoMode) return;
    if (!session || !activeOrganization) {
      setActivityLog([]);
      setStatsCount({ connected: 0, lost: 0, voicemail: 0, next: 0 });
      return;
    }
    if (!leadsLoading && leads.length > 0) {
      fetchRecentActivities(activeOrganization.id, 80)
        .then(recentActivities => {
          setActivityLog(mapActivitiesToItems(recentActivities, leads));
        })
        .catch(activityError => {
          console.error('Error fetching recent activities:', activityError?.message || activityError);
        });
    }
    if (!leadsLoading && leads.length === 0) setActivityLog([]);
  }, [leadsLoading, leads, session, activeOrganization, mapActivitiesToItems, demoMode]);

  useEffect(() => {
    const seenLeads = new Set<string>();
    const counts = { connected: 0, lost: 0, voicemail: 0, next: 0 };

    for (const item of activityLog) {
      if (item.action === 'connected' || item.action === 'lost' || item.action === 'voicemail' || item.action === 'next') {
        if (!seenLeads.has(item.leadId)) {
          seenLeads.add(item.leadId);
          counts[item.action] += 1;
        }
      }
    }
    setStatsCount(counts);
  }, [activityLog]);

  return (
    <ActivityContext.Provider value={{
      activityLog, setActivityLog, leadActivityItems, setLeadActivityItems,
      detailActivityFilter, setDetailActivityFilter,
      addActivity, refreshLeadActivities, getLocalLeadActivityItems,
      statsCount, setStatsCount, getLeadStatusLabel
    }}>
      {children}
    </ActivityContext.Provider>
  );
}
