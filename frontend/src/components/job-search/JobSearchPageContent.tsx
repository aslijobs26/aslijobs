"use client";

import { trackAnalyticsEvent } from "@/components/analytics/track-analytics-event";
import { JobSearchProductTour } from "@/components/product-tour/ProductTourMounts";
import { TakeTourButton } from "@/components/product-tour/ProductTourHost";
import { AskAiPanel } from "@/components/ask-ai/AskAiPanel";
import { JobSearchBar } from "@/components/job-search/JobSearchBar";
import { JobSearchFiltersSidebar } from "@/components/job-search/JobSearchFiltersSidebar";
import { JobSearchJobList } from "@/components/job-search/JobSearchJobList";
import { JobSearchMobileFilters } from "@/components/job-search/JobSearchMobileFilters";
import { JobSearchOverviewPanel } from "@/components/job-search/JobSearchOverviewPanel";
import { JobSearchPagination } from "@/components/job-search/JobSearchPagination";
import { JobSearchResultsHeader } from "@/components/job-search/JobSearchResultsHeader";
import { JobSearchWhatsAppBanner } from "@/components/job-search/JobSearchWhatsAppBanner";
import { JOB_SEARCH_RETURN_KEY } from "@/components/jobs/PublicJobDetailPage";
import { ROUTES } from "@/constants/routes";
import { useIsSiteLanguageReady, useSiteLanguage } from "@/i18n/site-language";
import { useTranslate } from "@/i18n/translate";
import {
  fetchPublicActiveJobByPublicId,
  fetchPublicActiveJobs,
  publicJobDetailRefetchInterval,
} from "@/services/public-jobs.service";
import {
  fetchSavedJobIds,
  removeSavedJob,
  saveJob,
  savedJobsQueryKeys,
} from "@/services/saved-jobs.service";
import type { JobSearchUrlState } from "@/types/job-search";
import {
  buildFetchPublicJobsParams,
  buildJobSearchLocationLabel,
  createEmptyJobSearchUrlState,
  jobSearchStateToSearchParams,
  parseJobSearchUrlState,
} from "@/utils/job-search-url";
import {
  buildPublicJobsListParams,
  resolvePublicJobsCountView,
  resolvePublicJobsListView,
  shouldEnablePublicJobsQuery,
} from "@/utils/public-jobs-query-state";
import { showAppToast } from "@/utils/share-job";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { getPublicJobsViewerKey } from "@/utils/auth-realm";
import { EMPLOYER_AUTH_CHANGE_EVENT } from "@/utils/employer-auth-storage";
import {
  getJobSeekerAccessToken,
  JOB_SEEKER_AUTH_CHANGE_EVENT,
} from "@/utils/job-seeker-auth-storage";
import { buildJobSeekerLoginHref } from "@/utils/safe-return-url";

const JOB_SEARCH_SCROLL_KEY = "asli-job-search-scroll";

/** Three-column split (filters + cards + sticky details) starts at lg (1024px+). */
const SPLIT_VIEW_MEDIA_QUERY = "(min-width: 1024px)";

function subscribeToSplitViewMedia(onStoreChange: () => void) {
  const media = window.matchMedia(SPLIT_VIEW_MEDIA_QUERY);
  media.addEventListener("change", onStoreChange);
  return () => media.removeEventListener("change", onStoreChange);
}

function getSplitViewSnapshot() {
  return window.matchMedia(SPLIT_VIEW_MEDIA_QUERY).matches;
}

function getServerSplitViewSnapshot() {
  return true;
}

function shouldOpenJobOnSeparatePage() {
  return !window.matchMedia(SPLIT_VIEW_MEDIA_QUERY).matches;
}

export function JobSearchPageContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const siteLanguage = useSiteLanguage();
  const isLanguageReady = useIsSiteLanguageReady();
  const t = useTranslate();
  const isSplitView = useSyncExternalStore(
    subscribeToSplitViewMedia,
    getSplitViewSnapshot,
    getServerSplitViewSnapshot,
  );

  const urlState = useMemo(
    () => parseJobSearchUrlState(new URLSearchParams(searchParams.toString())),
    [searchParams],
  );

  const [seekerAuthEpoch, setSeekerAuthEpoch] = useState(0);
  const isSeekerAuthenticated = Boolean(getJobSeekerAccessToken()?.trim());

  useEffect(() => {
    const bump = () => setSeekerAuthEpoch((value) => value + 1);
    window.addEventListener(JOB_SEEKER_AUTH_CHANGE_EVENT, bump);
    window.addEventListener(EMPLOYER_AUTH_CHANGE_EVENT, bump);
    window.addEventListener("storage", bump);
    return () => {
      window.removeEventListener(JOB_SEEKER_AUTH_CHANGE_EVENT, bump);
      window.removeEventListener(EMPLOYER_AUTH_CHANGE_EVENT, bump);
      window.removeEventListener("storage", bump);
    };
  }, []);

  useEffect(() => {
    const searched = ["q", "search", "within", "state", "city", "jobType", "experience", "gender", "workMode", "minSalary", "maxSalary"]
      .some((key) => searchParams.get(key)?.trim());
    if (!searched) return;
    trackAnalyticsEvent({
      eventName: "job_search",
      path: pathname || "/job-search",
      audience: "job_seeker",
    });
  }, [pathname, searchParams]);

  const savedIdsQuery = useQuery({
    queryKey: savedJobsQueryKeys.ids(),
    queryFn: fetchSavedJobIds,
    enabled: isSeekerAuthenticated,
    staleTime: 30_000,
  });

  useEffect(() => {
    if (!isSeekerAuthenticated) {
      return;
    }
    void queryClient.invalidateQueries({ queryKey: savedJobsQueryKeys.ids() });
  }, [seekerAuthEpoch, isSeekerAuthenticated, queryClient]);

  const bookmarkedIds = useMemo(
    () => new Set(savedIdsQuery.data ?? []),
    [savedIdsQuery.data],
  );

  const replaceUrlState = useCallback(
    (next: JobSearchUrlState) => {
      const params = jobSearchStateToSearchParams(next);
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    },
    [pathname, router],
  );

  const patchUrlState = useCallback(
    (patch: Partial<JobSearchUrlState>) => {
      replaceUrlState({ ...urlState, ...patch });
    },
    [replaceUrlState, urlState],
  );

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(JOB_SEARCH_SCROLL_KEY);
      if (!raw) {
        return;
      }
      sessionStorage.removeItem(JOB_SEARCH_SCROLL_KEY);
      const scrollY = Number(raw);
      if (!Number.isFinite(scrollY)) {
        return;
      }
      requestAnimationFrame(() => {
        window.scrollTo(0, scrollY);
      });
    } catch {
      // Ignore storage access errors.
    }
  }, []);

  const listParams = useMemo(
    () =>
      buildPublicJobsListParams(
        buildFetchPublicJobsParams(urlState),
        siteLanguage.code,
      ),
    [siteLanguage.code, urlState],
  );

  const seekerAuthKey = getPublicJobsViewerKey();
  const isJobsQueryEnabled = shouldEnablePublicJobsQuery(isLanguageReady);

  const jobsQuery = useQuery({
    queryKey: ["public-jobs", seekerAuthKey, seekerAuthEpoch, listParams],
    queryFn: ({ signal }) => fetchPublicActiveJobs(listParams, { signal }),
    enabled: isJobsQueryEnabled,
    placeholderData: (previous) => previous,
    staleTime: 30_000,
  });

  const jobs = useMemo(
    () => jobsQuery.data?.jobs ?? [],
    [jobsQuery.data?.jobs],
  );
  const jobIdsKey = useMemo(
    () => jobs.map((job) => job.jobId).join(","),
    [jobs],
  );
  const pagination = jobsQuery.data?.pagination;
  const cityFacets = jobsQuery.data?.facets?.cities ?? [];
  const hasJobsQueryData = jobsQuery.data !== undefined;
  const jobsListView = resolvePublicJobsListView({
    isLanguageReady,
    isError: jobsQuery.isError,
    error: jobsQuery.error,
    jobCount: jobs.length,
    hasQueryData: hasJobsQueryData,
  });
  const jobsCountView = resolvePublicJobsCountView({
    isLanguageReady,
    isError: jobsQuery.isError,
    error: jobsQuery.error,
    total: pagination?.total,
    hasQueryData: hasJobsQueryData,
  });
  const isJobsListLoading = jobsListView === "loading";
  const isJobsListError = jobsListView === "error";

  const selectedJobId = urlState.job;

  useEffect(() => {
    if (!isSplitView || isJobsListLoading || isJobsListError) {
      return;
    }

    if (jobs.length === 0) {
      if (selectedJobId) {
        const current = parseJobSearchUrlState(
          new URLSearchParams(searchParams.toString()),
        );
        replaceUrlState({ ...current, job: "" });
      }
      return;
    }

    const selectedExists = jobs.some((job) => job.jobId === selectedJobId);
    if (!selectedJobId || !selectedExists) {
      const nextJobId = jobs[0]?.jobId;
      if (nextJobId && nextJobId !== selectedJobId) {
        const current = parseJobSearchUrlState(
          new URLSearchParams(searchParams.toString()),
        );
        replaceUrlState({ ...current, job: nextJobId });
      }
    }
    // Intentionally avoid replaceUrlState identity to prevent loops.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isSplitView,
    isJobsListError,
    isJobsListLoading,
    selectedJobId,
    searchParams,
    jobIdsKey,
  ]);

  const detailJobId =
    selectedJobId || (isSplitView ? jobs[0]?.jobId : "") || "";

  const detailQuery = useQuery({
    queryKey: ["public-job", seekerAuthKey, seekerAuthEpoch, detailJobId, siteLanguage.code],
    queryFn: ({ signal }) =>
      fetchPublicActiveJobByPublicId(detailJobId, {
        signal,
        language: siteLanguage.code,
      }),
    enabled: Boolean(detailJobId) && isSplitView && isLanguageReady,
    retry: false,
    refetchInterval: (query) =>
      publicJobDetailRefetchInterval(
        query.state.data?.job.translationStatus,
        query.state.dataUpdateCount,
      ),
  });

  const locationLabel = useMemo(() => {
    const selectedJob =
      jobs.find((job) => job.jobId === selectedJobId) ?? jobs[0];
    const selectedCitySlug = urlState.cities[0] ?? "";

    if (selectedJob && (urlState.cities.length > 0 || urlState.state)) {
      return buildJobSearchLocationLabel(
        urlState.cities.length === 1 ? selectedJob.cityName : "",
        selectedJob.stateName,
        urlState.cities.length === 1
          ? selectedCitySlug
          : urlState.cities.join(", "),
        urlState.state,
      );
    }

    return buildJobSearchLocationLabel(
      "",
      "",
      urlState.cities.join(", "),
      urlState.state,
    );
  }, [jobs, selectedJobId, urlState.cities, urlState.state]);

  const headerLocationLabel = locationLabel;

  const handleSelectJob = (jobId: string) => {
    if (typeof window !== "undefined" && shouldOpenJobOnSeparatePage()) {
      const returnParams = new URLSearchParams(searchParams.toString());
      returnParams.delete("job");
      const returnQuery = returnParams.toString();
      const returnPath = returnQuery
        ? `${ROUTES.FIND_JOBS}?${returnQuery}`
        : ROUTES.FIND_JOBS;

      try {
        sessionStorage.setItem(JOB_SEARCH_RETURN_KEY, returnPath);
        sessionStorage.setItem(JOB_SEARCH_SCROLL_KEY, String(window.scrollY));
      } catch {
        // Ignore storage access errors.
      }

      router.push(ROUTES.jobPublic(jobId));
      return;
    }

    patchUrlState({ job: jobId });
  };

  const handleToggleBookmark = (jobId: string) => {
    if (!getJobSeekerAccessToken()?.trim()) {
      showAppToast("Please login as a Job Seeker to save jobs.", "error", 3200);
      router.push(buildJobSeekerLoginHref(pathname));
      return;
    }

    const isSaved = bookmarkedIds.has(jobId);
    const previousIds = savedIdsQuery.data ?? [];
    const nextIds = isSaved
      ? previousIds.filter((id) => id !== jobId)
      : [...previousIds, jobId];

    queryClient.setQueryData(savedJobsQueryKeys.ids(), nextIds);

    void (async () => {
      try {
        if (isSaved) {
          await removeSavedJob(jobId);
          showAppToast("Removed from saved jobs");
        } else {
          await saveJob(jobId);
          showAppToast("Job saved");
        }
        void queryClient.invalidateQueries({ queryKey: savedJobsQueryKeys.all });
      } catch {
        queryClient.setQueryData(savedJobsQueryKeys.ids(), previousIds);
        showAppToast(
          isSaved
            ? "Couldn’t remove saved job. Please try again."
            : "Couldn’t save job. Please try again.",
          "error",
        );
      }
    })();
  };

  const handleClearAll = () => {
    replaceUrlState(createEmptyJobSearchUrlState());
  };

  const handleClearFilters = () => {
    patchUrlState({
      within: "",
      experience: [],
      gender: "",
      workMode: [],
      minSalary: undefined,
      maxSalary: undefined,
      jobType: [],
      cities: [],
      page: 1,
    });
  };

  const isLocationLoading =
    Boolean(urlState.state) &&
    (isJobsListLoading ||
      (jobsQuery.isFetching && Boolean(jobsQuery.isPlaceholderData)));

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 xl:px-10 lg:py-8">
      <div className="mb-3 flex justify-end">
        <TakeTourButton className="inline-flex h-9 items-center rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-primary hover:bg-primary-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30" />
      </div>
      <JobSearchBar
        state={urlState}
        locationLabel={locationLabel}
        onSearch={({ q, state: nextState, cities }) => {
          patchUrlState({
            q,
            state: nextState,
            cities,
            page: 1,
            job: "",
          });
        }}
        onClearAll={handleClearAll}
      />

      <AskAiPanel role={urlState.q} location={locationLabel} />

      <div className="mt-4 md:hidden">
        <JobSearchMobileFilters
          state={urlState}
          cityFacets={cityFacets}
          isLocationLoading={isLocationLoading}
          onChange={patchUrlState}
          onClearFilters={handleClearFilters}
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[210px_minmax(0,1fr)] lg:items-start lg:gap-5 xl:grid-cols-[250px_minmax(0,1fr)] xl:gap-6">
        <div className="hidden md:block lg:sticky lg:top-24 lg:self-start">
          <JobSearchFiltersSidebar
            state={urlState}
            cityFacets={cityFacets}
            isLocationLoading={isLocationLoading}
            onChange={patchUrlState}
            onClearFilters={handleClearFilters}
          />
        </div>

        <div className="min-w-0">
          <div className="space-y-4">
            <JobSearchResultsHeader
              total={jobsCountView.type === "success" ? jobsCountView.total : 0}
              countStatus={jobsCountView.type}
              locationLabel={headerLocationLabel}
              sort={urlState.sort}
              onSortChange={(sort) =>
                patchUrlState({ sort, page: 1, job: "" })
              }
            />

            <JobSearchWhatsAppBanner />

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] xl:gap-5">
              <div className="min-w-0 space-y-4">
                <JobSearchJobList
                  jobs={jobs}
                  selectedJobId={detailJobId}
                  bookmarkedIds={bookmarkedIds}
                  isLoading={isJobsListLoading}
                  isError={isJobsListError}
                  isFetching={jobsQuery.isFetching && hasJobsQueryData}
                  emptyMessage={
                    urlState.minSalary !== undefined ||
                    urlState.maxSalary !== undefined
                      ? t("jobs.noJobsSalaryRange")
                      : undefined
                  }
                  onSelect={handleSelectJob}
                  onToggleBookmark={handleToggleBookmark}
                  onRetry={() => {
                    void jobsQuery.refetch();
                  }}
                  onClearFilters={handleClearAll}
                />

                {pagination ? (
                  <JobSearchPagination
                    page={pagination.page}
                    totalPages={pagination.totalPages}
                    onPageChange={(page) => {
                      patchUrlState({ page, job: "" });
                    }}
                  />
                ) : null}
              </div>

              {isSplitView ? (
                <div className="hidden min-w-0 lg:block">
                  <div className="sticky top-24 flex max-h-[calc(100vh-7rem)] flex-col overflow-hidden">
                    {detailJobId ? (
                      <JobSearchOverviewPanel
                        job={detailQuery.data?.job}
                        isLoading={detailQuery.isLoading}
                        isError={detailQuery.isError}
                        bookmarked={bookmarkedIds.has(detailJobId)}
                        onToggleBookmark={() =>
                          handleToggleBookmark(detailJobId)
                        }
                        onRetry={() => {
                          void detailQuery.refetch();
                        }}
                      />
                    ) : (
                      <div className="rounded-2xl border border-border-subtle bg-surface p-6 text-sm text-muted">
                        {t("jobs.selectJobToView")}
                      </div>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
      <JobSearchProductTour />
    </main>
  );
}
