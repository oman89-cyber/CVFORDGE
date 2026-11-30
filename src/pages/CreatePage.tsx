import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileTextIcon,
  UploadIcon,
  SparklesIcon,
  ArrowRightIcon,
} from '../components/common/Icons';
import { Badge } from '../components/common/Badge';
import './CreatePage.css';

export const CreatePage: React.FC = () => {
  const navigate = useNavigate();

  const handleCardClick = (path: string) => {
    navigate(path);
  };

  const handleKeyDown = (e: React.KeyboardEvent, path: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      navigate(path);
    }
  };

  return (
    <div className="cv-create-page">
      <div className="container">
        <div className="cv-create-header">
          <Badge variant="accent" icon={<SparklesIcon size={14} />}>
            New Document Setup
          </Badge>
          <h1 className="cv-create-title">How would you like to start?</h1>
          <p className="cv-create-subtitle">
            Choose a starting path that matches your current workflow. You can customize templates and
            content anytime in the editor.
          </p>
        </div>

        <div className="cv-create-selection-grid" role="region" aria-label="Creation options">
          {/* Card A — Create a CV */}
          <div
            className="cv-create-card"
            role="button"
            tabIndex={0}
            onClick={() => handleCardClick('/templates')}
            onKeyDown={(e) => handleKeyDown(e, '/templates')}
            aria-label="Create a CV: Start building your professional CV and explore our available designs"
          >
            <div className="cv-create-card__icon-box">
              <FileTextIcon size={28} />
            </div>
            <div className="cv-create-card__content">
              <h2 className="cv-create-card__title">Create a CV</h2>
              <p className="cv-create-card__desc">
                Start building your professional CV and explore our available designs.
              </p>
            </div>
            <div className="cv-create-card__action">
              <span className="cv-create-card__action-label">Explore designs</span>
              <ArrowRightIcon size={18} className="cv-create-card__arrow" />
            </div>
          </div>

          {/* Card B — Import from documents */}
          <div
            className="cv-create-card"
            role="button"
            tabIndex={0}
            onClick={() => handleCardClick('/import')}
            onKeyDown={(e) => handleKeyDown(e, '/import')}
            aria-label="Import from documents: Upload your existing resume and supporting documents to create a professional CV"
          >
            <div className="cv-create-card__icon-box cv-create-card__icon-box--alt">
              <UploadIcon size={28} />
            </div>
            <div className="cv-create-card__content">
              <h2 className="cv-create-card__title">Import from documents</h2>
              <p className="cv-create-card__desc">
                Upload your existing resume and supporting documents to create a professional CV.
              </p>
            </div>
            <div className="cv-create-card__action">
              <span className="cv-create-card__action-label">Upload files</span>
              <ArrowRightIcon size={18} className="cv-create-card__arrow" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
