using System.Globalization;
using System.Windows;
using System.Windows.Data;
using System.Windows.Media;
using StreamGuard.Core.Models;

namespace StreamGuard.App.Converters;

public sealed class RiskLevelToBrushConverter : IValueConverter
{
    private static readonly SolidColorBrush CriticalBrush = new(System.Windows.Media.Color.FromRgb(239, 68, 68));
    private static readonly SolidColorBrush SuspiciousBrush = new(System.Windows.Media.Color.FromRgb(245, 158, 11));
    private static readonly SolidColorBrush InfoBrush = new(System.Windows.Media.Color.FromRgb(56, 189, 248));
    private static readonly SolidColorBrush SafeBrush = new(System.Windows.Media.Color.FromRgb(16, 185, 129));

    public object Convert(object value, Type targetType, object parameter, CultureInfo culture)
    {
        return value is RiskLevel level ? level switch
        {
            RiskLevel.Critical => CriticalBrush,
            RiskLevel.Suspicious => SuspiciousBrush,
            RiskLevel.Info => InfoBrush,
            _ => SafeBrush
        } : SafeBrush;
    }

    public object ConvertBack(object value, Type targetType, object parameter, CultureInfo culture) => throw new NotImplementedException();
}

public sealed class RiskLevelToBgConverter : IValueConverter
{
    private static readonly SolidColorBrush CriticalBg = new(System.Windows.Media.Color.FromArgb(45, 239, 68, 68));
    private static readonly SolidColorBrush SuspiciousBg = new(System.Windows.Media.Color.FromArgb(45, 245, 158, 11));
    private static readonly SolidColorBrush InfoBg = new(System.Windows.Media.Color.FromArgb(40, 56, 189, 248));
    private static readonly SolidColorBrush SafeBg = new(System.Windows.Media.Color.FromArgb(35, 16, 185, 129));

    public object Convert(object value, Type targetType, object parameter, CultureInfo culture)
    {
        return value is RiskLevel level ? level switch
        {
            RiskLevel.Critical => CriticalBg,
            RiskLevel.Suspicious => SuspiciousBg,
            RiskLevel.Info => InfoBg,
            _ => SafeBg
        } : SafeBg;
    }

    public object ConvertBack(object value, Type targetType, object parameter, CultureInfo culture) => throw new NotImplementedException();
}

public sealed class DiffTypeToBrushConverter : IValueConverter
{
    private static readonly SolidColorBrush AddedBrush = new(System.Windows.Media.Color.FromRgb(239, 68, 68));
    private static readonly SolidColorBrush ModifiedBrush = new(System.Windows.Media.Color.FromRgb(245, 158, 11));
    private static readonly SolidColorBrush RemovedBrush = new(System.Windows.Media.Color.FromRgb(148, 163, 184));

    public object Convert(object value, Type targetType, object parameter, CultureInfo culture)
    {
        return value is DiffChangeType dt ? dt switch
        {
            DiffChangeType.Added => AddedBrush,
            DiffChangeType.Modified => ModifiedBrush,
            _ => RemovedBrush
        } : RemovedBrush;
    }

    public object ConvertBack(object value, Type targetType, object parameter, CultureInfo culture) => throw new NotImplementedException();
}

public sealed class NullToVisibilityConverter : IValueConverter
{
    public object Convert(object? value, Type targetType, object parameter, CultureInfo culture)
    {
        bool invert = parameter?.ToString() == "Invert";
        bool hasValue = value is string s ? !string.IsNullOrWhiteSpace(s) : value is not null;
        if (invert) hasValue = !hasValue;
        return hasValue ? Visibility.Visible : Visibility.Collapsed;
    }

    public object ConvertBack(object value, Type targetType, object parameter, CultureInfo culture) => throw new NotImplementedException();
}

public sealed class BoolToVisibilityConverter : IValueConverter
{
    public object Convert(object? value, Type targetType, object parameter, CultureInfo culture)
    {
        bool b = value is true;
        if (parameter?.ToString() == "Invert") b = !b;
        return b ? Visibility.Visible : Visibility.Collapsed;
    }

    public object ConvertBack(object value, Type targetType, object parameter, CultureInfo culture) => throw new NotImplementedException();
}

public sealed class TabEqualityToVisibilityConverter : IValueConverter
{
    public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
    {
        return string.Equals(value?.ToString(), parameter?.ToString(), StringComparison.OrdinalIgnoreCase)
            ? Visibility.Visible
            : Visibility.Collapsed;
    }

    public object ConvertBack(object value, Type targetType, object parameter, CultureInfo culture) => throw new NotImplementedException();
}
