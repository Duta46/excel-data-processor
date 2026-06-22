import React, { useState, useEffect } from 'react';
import { TreeNode } from '@/utils/hierarchy';

interface BudgetTreeProps {
  nodes: TreeNode[];
  selectedCodes: Set<string>;
  onSelectionChange: (newSelectedCodes: Set<string>) => void;
  disabledCodes?: Set<string>; // Codes already assigned to other units
  level?: number;
}

export const BudgetTree: React.FC<BudgetTreeProps> = ({
  nodes,
  selectedCodes,
  onSelectionChange,
  disabledCodes = new Set(),
  level = 0,
}) => {
  if (!nodes || nodes.length === 0) return null;

  return (
    <div
      className={`flex flex-col ${level > 0 ? 'ml-6 border-l border-slate-200 pl-2 dark:border-slate-800' : ''}`}
    >
      {nodes.map(node => (
        <BudgetTreeNode
          key={node.id}
          node={node}
          selectedCodes={selectedCodes}
          onSelectionChange={onSelectionChange}
          disabledCodes={disabledCodes}
          level={level}
        />
      ))}
    </div>
  );
};

interface BudgetTreeNodeProps {
  node: TreeNode;
  selectedCodes: Set<string>;
  onSelectionChange: (newSelectedCodes: Set<string>) => void;
  disabledCodes: Set<string>;
  level: number;
}

// Helper function to count all descendant nodes
const countAllDescendants = (n: TreeNode): number => {
  if (!n.children) return 0;
  let count = Object.keys(n.children).length;
  Object.values(n.children).forEach(child => {
    count += countAllDescendants(child);
  });
  return count;
};

// Helper function to count selected descendants
const countSelectedDescendants = (n: TreeNode, selected: Set<string>): number => {
  if (!n.children) return 0;
  let count = 0;
  Object.values(n.children).forEach(child => {
    if (selected.has(child.fullPath)) count++;
    count += countSelectedDescendants(child, selected);
  });
  return count;
};

const BudgetTreeNode: React.FC<BudgetTreeNodeProps> = ({
  node,
  selectedCodes,
  onSelectionChange,
  disabledCodes,
  level,
}) => {
  const [isExpanded, setIsExpanded] = useState(level < 1); // Auto-expand first level only
  const hasChildren = node.children && Object.keys(node.children).length > 0;

  // Check if this node is selected
  const isSelected = selectedCodes.has(node.fullPath);

  // Calculate selected children stats for indeterminate state and badge
  const totalDescendants = hasChildren ? countAllDescendants(node) : 0;
  const selectedDescendants = hasChildren ? countSelectedDescendants(node, selectedCodes) : 0;
  const hasSelectedChildren = selectedDescendants > 0;
  const allChildrenSelected = hasChildren && selectedDescendants === totalDescendants;
  const isIndeterminate = hasSelectedChildren && !allChildrenSelected && !isSelected;

  // Recursive function to check if a node is "effectively disabled"
  // A node is effectively disabled if:
  // 1. It's directly in disabledCodes, OR
  // 2. It has children AND all children are effectively disabled
  const isNodeEffectivelyDisabled = (n: TreeNode): boolean => {
    // If directly disabled
    if (disabledCodes.has(n.fullPath)) return true;

    // If no children, not disabled
    if (!n.children || Object.keys(n.children).length === 0) return false;

    // Check if ALL children are effectively disabled
    return Object.values(n.children).every(child => isNodeEffectivelyDisabled(child));
  };

  // Count effectively disabled descendants for badge
  const countEffectivelyDisabledDescendants = (n: TreeNode): number => {
    if (!n.children) return 0;
    let count = 0;
    Object.values(n.children).forEach(child => {
      if (isNodeEffectivelyDisabled(child)) count++;
      // Only count further if child is not effectively disabled (to avoid double counting)
      if (!isNodeEffectivelyDisabled(child)) {
        count += countEffectivelyDisabledDescendants(child);
      }
    });
    return count;
  };

  const disabledDescendants = hasChildren ? countEffectivelyDisabledDescendants(node) : 0;
  const hasDisabledChildren = disabledDescendants > 0;

  // Node is disabled if effectively disabled
  const isDisabled = isNodeEffectivelyDisabled(node);

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsExpanded(!isExpanded);
  };

  const handleCheckboxChange = () => {
    // Don't allow changes if disabled
    if (isDisabled) return;

    const newSelected = new Set(selectedCodes);
    const isSelecting = !isSelected;

    if (isSelecting) {
      // Select this node
      newSelected.add(node.fullPath);
      // Select all children recursively (except disabled ones)
      const selectChildren = (n: TreeNode) => {
        if (n.children) {
          Object.values(n.children).forEach(child => {
            if (!disabledCodes.has(child.fullPath)) {
              newSelected.add(child.fullPath);
            }
            selectChildren(child);
          });
        }
      };
      selectChildren(node);
    } else {
      // Deselect this node
      newSelected.delete(node.fullPath);
      // Deselect all children recursively
      const deselectChildren = (n: TreeNode) => {
        if (n.children) {
          Object.values(n.children).forEach(child => {
            newSelected.delete(child.fullPath);
            deselectChildren(child);
          });
        }
      };
      deselectChildren(node);
    }

    onSelectionChange(newSelected);
  };

  return (
    <div className="flex flex-col">
      <div className="flex items-center rounded py-1 transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
        <button
          onClick={handleToggle}
          className={`mr-1 rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 ${
            !hasChildren ? 'invisible' : ''
          }`}
        >
          {isExpanded ? (
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="6 9 12 15 18 9"></polyline>
            </svg>
          ) : (
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="9 18 15 12 9 6"></polyline>
            </svg>
          )}
        </button>

        <div className="flex flex-1 items-center space-x-2">
          <div
            className={`flex h-4 w-4 items-center justify-center rounded border ${
              isDisabled
                ? 'cursor-not-allowed border-slate-300 bg-slate-200 dark:border-slate-700 dark:bg-slate-800/80'
                : isSelected
                  ? 'cursor-pointer border-blue-600 bg-blue-600 text-white'
                  : isIndeterminate
                    ? 'cursor-pointer border-blue-300 bg-blue-100 dark:border-blue-500/50 dark:bg-blue-500/15'
                    : 'cursor-pointer border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900/70'
            }`}
            onClick={handleCheckboxChange}
            title={isDisabled ? 'Kode ini sudah digunakan unit lain' : undefined}
          >
            {isDisabled && (
              <svg
                width="10"
                height="10"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-slate-400 dark:text-slate-500"
              >
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            )}
            {!isDisabled && isSelected && (
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
            )}
            {!isDisabled && isIndeterminate && (
              <svg
                width="10"
                height="10"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-blue-600 dark:text-blue-300"
              >
                <line x1="5" y1="12" x2="19" y2="12"></line>
              </svg>
            )}
          </div>

          <span
            className={`flex cursor-pointer select-none items-center gap-2 text-sm ${
              isDisabled
                ? 'text-slate-400 dark:text-slate-500'
                : 'text-slate-700 dark:text-slate-200'
            }`}
            onClick={handleToggle}
          >
            <span
              className={`font-mono font-medium ${
                isDisabled
                  ? 'text-slate-400 dark:text-slate-500'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {node.name}
            </span>
            {isDisabled && (
              <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                sudah dipakai
              </span>
            )}
            {hasChildren && hasSelectedChildren && !isSelected && !isDisabled && (
              <span className="rounded-full bg-blue-100 px-1.5 py-0.5 text-xs font-medium text-blue-700 dark:bg-blue-500/15 dark:text-blue-200">
                {selectedDescendants} terpilih
              </span>
            )}
            {hasChildren && hasDisabledChildren && !isDisabled && (
              <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                {disabledDescendants} terpakai
              </span>
            )}
          </span>
        </div>
      </div>

      {hasChildren && isExpanded && (
        <BudgetTree
          nodes={Object.values(node.children).sort((a, b) => a.name.localeCompare(b.name))}
          selectedCodes={selectedCodes}
          onSelectionChange={onSelectionChange}
          disabledCodes={disabledCodes}
          level={level + 1}
        />
      )}
    </div>
  );
};
