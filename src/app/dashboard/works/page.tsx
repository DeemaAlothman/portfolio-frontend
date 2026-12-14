"use client";

import { useState, useEffect } from "react";
import ProtectedRoute from "@/components/layout/ProtectedRoute";
import Button from "@/components/auth/Button";
import { worksAPI, Work, WorkType, CategoryType } from "@/lib/services/worksAPI";
import { clientsAPI, Client } from "@/lib/services/clientsAPI";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Carousel from "@/components/ui/Carousel";
import Link from "next/link";
import { REEL_CATEGORIES, DESIGN_CATEGORIES } from "@/lib/categoryOptions";

const PAGE_SIZE = 12;

function WorksContent() {
  const [works, setWorks] = useState<Work[]>([]);
  const [totalWorks, setTotalWorks] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [companies, setCompanies] = useState<Client[]>([]);
  const [individualNames, setIndividualNames] = useState<string[]>([]);
  const [filters, setFilters] = useState({
    type: "" as WorkType | "",
    category: "" as CategoryType | "",
    // قيمة الفلتر الموحّد: "company:<id>" للشركات أو "individual:<name>" للأفراد
    client: "" as string,
    tag: "" as string,
  });
  const [deleteModal, setDeleteModal] = useState<{ isOpen: boolean; work: Work | null }>({
    isOpen: false,
    work: null,
  });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleteModal, setBulkDeleteModal] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [moveCompanyId, setMoveCompanyId] = useState("");
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    loadWorks();
  }, [filters, page]);

  // أي تغيير بالفلاتر بيرجعنا لأول صفحة
  useEffect(() => {
    setPage(1);
  }, [filters]);

  // التحديد مرتبط بالصفحة الحالية بس - أي تغيير فلتر/صفحة بيصفّر التحديد
  useEffect(() => {
    setSelectedIds(new Set());
  }, [filters, page]);

  useEffect(() => {
    loadClientOptions();
  }, []);

  // تحميل قوائم الشركات وأسماء الأفراد لملء قائمة فلتر "العميل"
  const loadClientOptions = async () => {
    try {
      const [companiesData, allWorksPage] = await Promise.all([
        clientsAPI.getAll(),
        worksAPI.getAll(),
      ]);

      setCompanies(Array.isArray(companiesData) ? companiesData : []);

      const names = Array.from(
        new Set(
          allWorksPage.items
            .filter((w) => w.category === "INDIVIDUAL" && w.clientName)
            .map((w) => w.clientName as string)
        )
      ).sort((a, b) => a.localeCompare(b, "ar"));

      setIndividualNames(names);
    } catch {
      // فشل تحميل قوائم الفلتر لا يجب أن يمنع عرض الأعمال نفسها
    }
  };

  const loadWorks = async () => {
    try {
      setLoading(true);
      setError("");

      const separatorIndex = filters.client.indexOf(":");
      const clientKind = separatorIndex === -1 ? "" : filters.client.slice(0, separatorIndex);
      const clientValue = separatorIndex === -1 ? "" : filters.client.slice(separatorIndex + 1);

      const { items, total } = await worksAPI.getAll({
        ...(filters.type && { type: filters.type as WorkType }),
        ...(filters.category && { category: filters.category as CategoryType }),
        ...(clientKind === "company" && { companyId: clientValue }),
        ...(clientKind === "individual" && { clientName: clientValue }),
        ...((filters.type === "REEL" || filters.type === "DESIGN") && filters.tag && { tag: filters.tag }),
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      });
      setWorks(items);
      setTotalWorks(total);
    } catch (err: any) {
      setError(err.message || "فشل تحميل الأعمال");
      setWorks([]);
      setTotalWorks(0);
    } finally {
      setLoading(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalWorks / PAGE_SIZE));

  const handleDeleteClick = (work: Work) => {
    setDeleteModal({ isOpen: true, work });
  };

  const handleDeleteConfirm = async () => {
    if (!deleteModal.work) return;

    try {
      await worksAPI.delete(deleteModal.work.id);
      setWorks(works.filter((work) => work.id !== deleteModal.work!.id));
      setDeleteModal({ isOpen: false, work: null });
    } catch (err: any) {
      setError(err.message || "فشل حذف العمل");
      setDeleteModal({ isOpen: false, work: null });
    }
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelectedIds((prev) =>
      prev.size === works.length ? new Set() : new Set(works.map((w) => w.id))
    );
  };

  const handleBulkDeleteConfirm = async () => {
    setBulkDeleting(true);
    setError("");
    const ids = Array.from(selectedIds);
    const failedIds: string[] = [];

    for (const id of ids) {
      try {
        await worksAPI.delete(id);
      } catch {
        failedIds.push(id);
      }
    }

    setWorks((prev) => prev.filter((w) => failedIds.includes(w.id) || !ids.includes(w.id)));
    setSelectedIds(new Set(failedIds));
    setTotalWorks((prev) => prev - (ids.length - failedIds.length));

    if (failedIds.length > 0) {
      setError(`تم حذف ${ids.length - failedIds.length} من ${ids.length}. فشل حذف ${failedIds.length} عمل، جرّبي مرة ثانية.`);
    }

    setBulkDeleting(false);
    setBulkDeleteModal(false);
  };

  // نقل الأعمال المحددة لشركة: بيغيّر الفئة والشركة بس، بدون إرسال أي ملف،
  // فالميديا والعنوان والوصف وباقي الحقول بتضل متل ما هي
  const handleBulkMoveConfirm = async () => {
    if (!moveCompanyId) return;

    setMoving(true);
    setError("");
    const ids = Array.from(selectedIds);
    const failedIds: string[] = [];

    for (const id of ids) {
      try {
        await worksAPI.update(id, { category: "CORPORATE", companyId: moveCompanyId });
      } catch {
        failedIds.push(id);
      }
    }

    await loadWorks();
    loadClientOptions();
    setSelectedIds(new Set(failedIds));

    if (failedIds.length > 0) {
      setError(`تم نقل ${ids.length - failedIds.length} من ${ids.length}. فشل نقل ${failedIds.length} عمل، جرّبي مرة ثانية.`);
    }

    setMoving(false);
    setMoveModalOpen(false);
    setMoveCompanyId("");
  };

  const getTypeLabel = (type: WorkType) => {
    const labels: Record<WorkType, string> = {
      LOGO: "شعار",
      WEBSITE: "موقع ويب",
      SOCIAL_MEDIA: "تصاميم سوشيال ميديا",
      REEL: "ريل",
      DESIGN: "تصميم",
    };
    return labels[type];
  };

  const getCategoryBadge = (category: CategoryType) => {
    const styles: Record<CategoryType, string> = {
      INDIVIDUAL: "bg-primary/20 text-primary",
      CORPORATE: "bg-accent text-foreground",
    };

    const labels: Record<CategoryType, string> = {
      INDIVIDUAL: "فرد",
      CORPORATE: "شركة",
    };

    return (
      <span className={`px-3 py-1 rounded-full text-xs font-medium ${styles[category]}`}>
        {labels[category]}
      </span>
    );
  };

  return (
    <div className="min-h-screen p-8">
      <div className="max-w-7xl mx-auto">
        {/* Back Button */}
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-2 px-4 py-2 bg-primary/10 text-primary rounded-xl hover:bg-primary/20 transition-colors font-medium mb-6"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19l7-7-7-7" />
          </svg>
          العودة للداشبورد
        </Link>

        {/* Header */}
        <div className="flex justify-between items-center mb-8">
          <div>
            <h1 className="text-4xl font-bold text-primary mb-2">الأعمال</h1>
            <p className="text-foreground/60">إدارة أعمال البورتفوليو</p>
          </div>
          <div className="w-48">
            <Link href="/dashboard/works/new">
              <Button variant="primary">+ إضافة عمل جديد</Button>
            </Link>
          </div>
        </div>

        {/* Filters */}
        <div className="mb-6 p-4 bg-white rounded-lg border-2 border-border">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">
                نوع العمل
              </label>
              <select
                value={filters.type}
                onChange={(e) => setFilters({ ...filters, type: e.target.value as WorkType | "", tag: "" })}
                className="w-full px-4 py-2 rounded-lg bg-input-bg text-foreground border-2 border-border focus:border-primary focus:outline-none"
              >
                <option value="">الكل</option>
                <option value="LOGO">شعار</option>
                <option value="WEBSITE">موقع ويب</option>
                <option value="SOCIAL_MEDIA">تصاميم سوشيال ميديا</option>
                <option value="REEL">ريل</option>
                <option value="DESIGN">تصميم</option>
              </select>
            </div>

            {(filters.type === "REEL" || filters.type === "DESIGN") && (
              <div>
                <label className="block text-sm font-medium text-foreground mb-2">
                  التصنيف الفرعي
                </label>
                <select
                  value={filters.tag}
                  onChange={(e) => setFilters({ ...filters, tag: e.target.value })}
                  className="w-full px-4 py-2 rounded-lg bg-input-bg text-foreground border-2 border-border focus:border-primary focus:outline-none"
                >
                  <option value="">الكل</option>
                  {(filters.type === "REEL" ? REEL_CATEGORIES : DESIGN_CATEGORIES).map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-foreground mb-2">
                الفئة
              </label>
              <select
                value={filters.category}
                onChange={(e) => setFilters({ ...filters, category: e.target.value as CategoryType | "" })}
                className="w-full px-4 py-2 rounded-lg bg-input-bg text-foreground border-2 border-border focus:border-primary focus:outline-none"
              >
                <option value="">الكل</option>
                <option value="INDIVIDUAL">أفراد</option>
                <option value="CORPORATE">شركات</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-foreground mb-2">
                العميل
              </label>
              <select
                value={filters.client}
                onChange={(e) => setFilters({ ...filters, client: e.target.value })}
                className="w-full px-4 py-2 rounded-lg bg-input-bg text-foreground border-2 border-border focus:border-primary focus:outline-none"
              >
                <option value="">الكل</option>
                {companies.length > 0 && (
                  <optgroup label="شركات">
                    {companies.map((c) => (
                      <option key={c.id} value={`company:${c.id}`}>
                        {c.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                {individualNames.length > 0 && (
                  <optgroup label="أفراد">
                    {individualNames.map((name) => (
                      <option key={name} value={`individual:${name}`}>
                        {name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>

            <div className="flex items-end">
              <button
                onClick={() => setFilters({ type: "", category: "", client: "", tag: "" })}
                className="w-full px-4 py-2 rounded-lg border-2 border-border text-foreground hover:bg-accent transition-colors"
              >
                إعادة تعيين
              </button>
            </div>
          </div>
        </div>

        {/* Error State */}
        {error && (
          <div className="mb-6 p-4 rounded-lg bg-error/10 border-2 border-error/20 text-error">
            {error}
          </div>
        )}

        {/* Loading State */}
        {loading ? (
          <div className="flex justify-center items-center py-12">
            <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <>
            {/* Bulk Selection Toolbar */}
            {works.length > 0 && (
              <div className="flex items-center justify-between mb-4 p-3 bg-white rounded-lg border-2 border-border">
                <button
                  onClick={toggleSelectAll}
                  className="px-4 py-2 rounded-lg border-2 border-border text-foreground hover:bg-accent transition-colors text-sm"
                >
                  {selectedIds.size === works.length ? "إلغاء تحديد الكل" : `تحديد الكل بهالصفحة (${works.length})`}
                </button>
                <div className="flex gap-2">
                  <button
                    onClick={() => setMoveModalOpen(true)}
                    disabled={selectedIds.size === 0}
                    className="px-4 py-2 rounded-lg border-2 border-primary text-primary hover:bg-primary/10 transition-colors text-sm disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    نقل المحدد لشركة ({selectedIds.size})
                  </button>
                  <button
                    onClick={() => setBulkDeleteModal(true)}
                    disabled={selectedIds.size === 0}
                    className="px-4 py-2 rounded-lg border-2 border-error text-error hover:bg-error/10 transition-colors text-sm disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    حذف المحدد ({selectedIds.size})
                  </button>
                </div>
              </div>
            )}

            {/* Works Grid */}
            {works.length === 0 ? (
              <div className="text-center py-12 bg-white rounded-lg border-2 border-border">
                <p className="text-foreground/60 mb-4">لا توجد أعمال بعد</p>
                <Link href="/dashboard/works/new">
                  <Button variant="primary" className="max-w-xs mx-auto">
                    إضافة أول عمل
                  </Button>
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-start">
                {works.map((work) => {
                  // كل سجل الآن عنده mediaUrl واحد (الباك اند ينشئ سجل منفصل لكل ملف)
                  const isVideo = work.type === "REEL";
                  const mediaUrl = work.mediaUrl;

                  return (
                  <div
                    key={work.id}
                    className={`relative bg-white rounded-lg border-2 hover:shadow-lg transition-all overflow-hidden ${
                      selectedIds.has(work.id) ? "border-primary" : "border-border"
                    }`}
                  >
                    {/* Select checkbox */}
                    <label className="absolute top-2 left-2 z-10 flex items-center justify-center w-7 h-7 rounded-full bg-white/90 shadow-soft cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(work.id)}
                        onChange={() => toggleSelected(work.id)}
                        className="w-4 h-4 cursor-pointer accent-primary"
                      />
                    </label>

                    {/* Image/Video */}
                    {work.mediaUrls && work.mediaUrls.length > 1 ? (
                      <div className="bg-secondary relative">
                        <Carousel
                          items={work.mediaUrls.map((url) => ({ url, type: isVideo ? "VIDEO" : "IMAGE" }))}
                          alt={work.title || ''}
                        />
                      </div>
                    ) : mediaUrl ? (
                      <div className="bg-secondary relative">
                        {isVideo ? (
                          <video
                            src={mediaUrl}
                            controls
                            className="w-full h-auto"
                          />
                        ) : (
                          <img
                            src={mediaUrl}
                            alt={work.title || ''}
                            className="w-full h-auto"
                            onError={(e) => {
                              console.error("Image load error:", mediaUrl);
                              e.currentTarget.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='100' height='100'%3E%3Ctext x='50%25' y='50%25' font-size='48' text-anchor='middle' dy='.3em'%3E🖼️%3C/text%3E%3C/svg%3E";
                            }}
                          />
                        )}
                      </div>
                    ) : (
                      <div className="aspect-video bg-secondary flex items-center justify-center">
                        <span className="text-4xl">
                          {work.type === "LOGO" && "🏷️"}
                          {work.type === "WEBSITE" && "🌐"}
                          {work.type === "SOCIAL_MEDIA" && "📱"}
                          {work.type === "REEL" && "🎬"}
                          {work.type === "DESIGN" && "🖼️"}
                        </span>
                      </div>
                    )}

                    {/* Content */}
                    <div className="p-4">
                      <div className="flex items-start justify-between mb-2">
                        {work.title && (
                          <h3 className="text-lg font-semibold text-primary line-clamp-1">
                            {work.title}
                          </h3>
                        )}
                        {getCategoryBadge(work.category)}
                      </div>

                      <div className="space-y-2 mb-4">
                        <p className="text-sm text-foreground/70">
                          <span className="font-medium">النوع:</span> {getTypeLabel(work.type)}
                        </p>
                        {work.tag && (
                          <p className="text-sm text-foreground/70">
                            <span className="font-medium">التصنيف:</span> {work.tag}
                          </p>
                        )}
                        {work.company && (
                          <p className="text-sm text-foreground/70">
                            <span className="font-medium">الشركة:</span> {work.company.name}
                          </p>
                        )}
                        {work.clientName && (
                          <p className="text-sm text-foreground/70">
                            <span className="font-medium">العميل:</span> {work.clientName}
                          </p>
                        )}
                        {work.type === "WEBSITE" && work.websiteUrl && (
                          <p className="text-sm text-foreground/70">
                            <span className="font-medium">الرابط:</span>{" "}
                            <a
                              href={work.websiteUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-primary hover:underline"
                            >
                              {work.websiteUrl}
                            </a>
                          </p>
                        )}
                        {work.description && (
                          <p className="text-sm text-foreground/60 line-clamp-2">
                            {work.description}
                          </p>
                        )}
                      </div>

                      {/* Actions */}
                      <div className="flex gap-2">
                        <Link href={`/dashboard/works/${work.id}/edit`} className="flex-1">
                          <button className="w-full px-4 py-2 rounded-lg bg-primary text-white hover:bg-primary/90 transition-colors text-sm">
                            تعديل
                          </button>
                        </Link>
                        <button
                          onClick={() => handleDeleteClick(work)}
                          className="px-4 py-2 rounded-lg border-2 border-error text-error hover:bg-error/10 transition-colors text-sm"
                        >
                          حذف
                        </button>
                      </div>
                    </div>
                  </div>
                );
                })}
              </div>
            )}

            {/* Pagination */}
            {totalWorks > 0 && (
              <div className="flex items-center justify-center gap-4 mt-8">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="px-4 py-2 rounded-lg border-2 border-border text-foreground hover:bg-accent transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  السابق
                </button>
                <span className="text-sm text-foreground/70">
                  صفحة {page} من {totalPages} ({totalWorks} عمل)
                </span>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages}
                  className="px-4 py-2 rounded-lg border-2 border-border text-foreground hover:bg-accent transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  التالي
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={deleteModal.isOpen}
        onClose={() => setDeleteModal({ isOpen: false, work: null })}
        onConfirm={handleDeleteConfirm}
        title="حذف العمل"
        message={`هل أنت متأكد من حذف العمل "${deleteModal.work?.title || 'بدون عنوان'}"؟\n\nسيتم حذف العمل نهائياً ولا يمكن التراجع عن هذا الإجراء.`}
        confirmText="حذف"
        cancelText="إلغاء"
        variant="danger"
      />

      {/* Bulk Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={bulkDeleteModal}
        onClose={() => setBulkDeleteModal(false)}
        onConfirm={handleBulkDeleteConfirm}
        title="حذف الأعمال المحددة"
        message={`هل أنت متأكد من حذف ${selectedIds.size} عمل؟\n\nسيتم حذف كل الأعمال المحددة نهائياً ولا يمكن التراجع عن هذا الإجراء.${bulkDeleting ? "\n\nجاري الحذف..." : ""}`}
        confirmText={bulkDeleting ? "جاري الحذف..." : "حذف الكل"}
        cancelText="إلغاء"
        variant="danger"
      />

      {/* Bulk Move To Company Modal */}
      {moveModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => !moving && setMoveModalOpen(false)}
          />
          <div className="relative bg-white rounded-2xl shadow-2xl max-w-md w-full p-8">
            <h3 className="text-2xl font-bold text-foreground mb-3 text-center">نقل الأعمال لشركة</h3>
            <p className="text-foreground/70 leading-relaxed text-center mb-6">
              رح تتحول {selectedIds.size} عمل محدد لفئة &quot;شركة&quot; وتنربط بالشركة اللي بتختاريها.
              الملفات والعنوان والوصف ما بيتغيّروا.
            </p>

            <label className="block text-sm font-medium text-foreground mb-2">الشركة</label>
            <select
              value={moveCompanyId}
              onChange={(e) => setMoveCompanyId(e.target.value)}
              disabled={moving}
              className="w-full px-4 py-2 rounded-lg bg-input-bg text-foreground border-2 border-border focus:border-primary focus:outline-none mb-6"
            >
              <option value="">اختاري الشركة</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <div className="flex gap-3">
              <button
                onClick={() => setMoveModalOpen(false)}
                disabled={moving}
                className="flex-1 px-6 py-3 rounded-xl border-2 border-border text-foreground hover:bg-accent transition-all font-medium disabled:opacity-40"
              >
                إلغاء
              </button>
              <button
                onClick={handleBulkMoveConfirm}
                disabled={!moveCompanyId || moving}
                className="flex-1 px-6 py-3 rounded-xl bg-primary hover:bg-primary/90 text-white transition-all font-medium disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {moving ? "جاري النقل..." : "نقل"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function WorksPage() {
  return (
    <ProtectedRoute>
      <WorksContent />
    </ProtectedRoute>
  );
}
